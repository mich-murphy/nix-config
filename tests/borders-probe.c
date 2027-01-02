// Compile the patched translation unit, not a copy of its static helpers.
// Only public frameworks are linked. Reachable WindowServer calls must have
// a double here or fail to link; main.c (the daemon) is never compiled.
#include <CoreGraphics/CoreGraphics.h>
#include <libproc.h>

static CGError fixture_display_list(uint32_t max, CGDirectDisplayID *ids, uint32_t *count);
static CGRect fixture_display_bounds(CGDirectDisplayID id);
static int fixture_proc_name(int pid, void *buffer, uint32_t size);

#define CGGetActiveDisplayList fixture_display_list
#define CGDisplayBounds fixture_display_bounds
#define proc_name fixture_proc_name
#include "border.c"

// Run the delayed exit work deterministically without timers or a main loop.
#undef DELAY_ASYNC_EXEC_ON_MAIN_THREAD
#define DELAY_ASYNC_EXEC_ON_MAIN_THREAD(delay, code) do { code } while (0)
#include "misc/mission_control.h"

static CGRect displays[2];
static uint32_t display_count, queried_display;
static double display_radii[2];
static int display_failure;

CGError fixture_display_list(uint32_t max, CGDirectDisplayID *ids, uint32_t *count) {
  if (display_failure == 1) return kCGErrorFailure;
  *count = max && max < display_count ? max : display_count;
  if (ids) for (uint32_t i = 0; i < *count; i++) ids[i] = i + 1;
  return kCGErrorSuccess;
}

CGRect fixture_display_bounds(CGDirectDisplayID id) { return displays[id - 1]; }

static CGError display_corner_radii(uint32_t id, double *tl, double *tr, double *bl, double *br) {
  queried_display = id;
  if (display_failure == 2) return kCGErrorFailure;
  *tl = *tr = *bl = *br = display_radii[id - 1];
  return kCGErrorSuccess;
}

CGError (*JBSLSDisplayGetCornerRadii)(uint32_t, double *, double *, double *, double *) = display_corner_radii;

// Synthetic records are returned to real Core Foundation queries in their
// supplied front-to-back order. This is not a WindowServer iterator model.
struct window_observation {
  uint32_t id, parent;
  bool shown, exists;
  int level;
  const char *owner;
  CGRect bounds;
};
static struct window_observation observations[32];
static int observation_count;
static CFIndex cursor;
static const uint32_t target = 10;
static float reported_radius;
static int target_queries, radius_reads;

static struct window_observation *find_observation(uint32_t id) {
  for (int i = 0; i < observation_count; i++) {
    if (observations[i].id == id) return &observations[i];
  }
  return NULL;
}

static struct window_observation *observe(uint32_t id) {
  struct window_observation *observation = find_observation(id);
  assert(observation);
  return observation;
}

static uint32_t window_id(CFTypeRef iterator) {
  uint32_t id;
  assert(CFNumberGetValue(CFArrayGetValueAtIndex(iterator, cursor), kCFNumberSInt32Type, &id));
  return id;
}

CFArrayRef SLSCopyAssociatedWindows(int cid, uint32_t wid) {
  assert(wid == target);
  uint32_t ids[32] = { wid };
  assert(observation_count < 32);
  for (int i = 0; i < observation_count; i++) ids[i + 1] = observations[i].id;
  return cfarray_of_cfnumbers(ids, sizeof(*ids), observation_count + 1, kCFNumberSInt32Type);
}

CFTypeRef SLSWindowQueryWindows(int cid, CFArrayRef windows, uint32_t options) {
  target_queries++;
  return CFRetain(windows);
}
CFTypeRef SLSWindowQueryResultCopyWindows(CFTypeRef query) {
  cursor = -1;
  return CFRetain(query);
}
int SLSWindowIteratorGetCount(CFTypeRef iterator) { return (int)CFArrayGetCount(iterator); }
bool SLSWindowIteratorAdvance(CFTypeRef iterator) { return ++cursor < CFArrayGetCount(iterator); }
uint32_t SLSWindowIteratorGetWindowID(CFTypeRef iterator) { return window_id(iterator); }
uint32_t SLSWindowIteratorGetParentID(CFTypeRef iterator) {
  uint32_t id = window_id(iterator);
  return id == target ? 0 : observe(id)->parent;
}
uint64_t SLSWindowIteratorGetTags(CFTypeRef iterator) {
  assert(window_id(iterator) == target);
  return WINDOW_TAG_STICKY | WINDOW_TAG_DOCUMENT;
}
int SLSWindowIteratorGetLevel(CFTypeRef iterator) {
  uint32_t id = window_id(iterator);
  return id == target ? 7 : observe(id)->level;
}
CGError SLSWindowIsOrderedIn(int cid, uint32_t id, bool *shown) {
  *shown = observe(id)->shown;
  return kCGErrorSuccess;
}

static CFArrayRef window_corner_radii(CFTypeRef iterator) {
  assert(window_id(iterator) == target);
  radius_reads++;
  return cfarray_of_cfnumbers(&reported_radius, sizeof(reported_radius), 1, kCFNumberFloatType);
}
CFArrayRef (*JBSLSWindowIteratorGetCornerRadii)(CFTypeRef) = window_corner_radii;

CGError SLSTransactionOrderWindow(CFTypeRef transaction, uint32_t id, int order, uint32_t relative) {
  printf("[%u,%d,%u]\n", id, order, relative);
  return kCGErrorSuccess;
}

struct table g_windows;
bool g_mission_control_active;
static int hides, redraws, focuses;
void windows_hide_all(struct table *windows) { hides++; }
void windows_draw_borders_on_current_spaces(struct table *windows) { redraws++; }
void windows_determine_and_focus_active_window(struct table *windows) { focuses++; }

CGError SLSGetWindowOwner(int cid, uint32_t id, int *owner) {
  *owner = observe(id)->exists ? (int)id : 0;
  return *owner ? kCGErrorSuccess : kCGErrorFailure;
}
CGError SLSConnectionGetPID(int cid, pid_t *pid) { *pid = cid; return kCGErrorSuccess; }
int fixture_proc_name(int pid, void *buffer, uint32_t size) {
  return snprintf(buffer, size, "%s", observe(pid)->owner);
}
CGError SLSGetWindowBounds(int cid, uint32_t id, CGRect *bounds) {
  *bounds = observe(id)->bounds;
  return kCGErrorSuccess;
}

// Arguments come from the JS test, in the order read here. Each invocation
// starts with fresh production state and no reused or writable native cache.
struct args { int count; char **values; };
static const char *next(struct args *args) {
  assert(args->count > 0);
  args->count--;
  return *args->values++;
}
static double number(struct args *args) { return atof(next(args)); }
static CGRect rect(struct args *args) {
  double x = number(args), y = number(args), w = number(args), h = number(args);
  return CGRectMake(x, y, w, h);
}

static void print_rect(CGRect r) {
  printf("[%.17g,%.17g,%.17g,%.17g]\n", r.origin.x, r.origin.y, r.size.width, r.size.height);
}

static void layout(struct args *args) {
  CGRect frame = rect(args);
  struct border border = {0};
  struct settings settings = {0};
  settings.border_width = number(args);
  border.radius = number(args);
  border.inner_radius = number(args);
  border.is_proxy = number(args);
  settings.show_background = number(args);
  settings.hidpi = number(args);
  CGRect pieces[BORDER_MAX_PIECES];
  int count = border_layout_pieces(&border, frame, &settings, pieces);
  for (int i = 0; i < count; i++) print_rect(pieces[i]);
}

static CGContextRef bitmap(size_t width, size_t height, int scale) {
  CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef ctx = CGBitmapContextCreate(NULL, width * scale, height * scale,
                                          8, 0, space, kCGImageAlphaPremultipliedLast);
  CGColorSpaceRelease(space);
  assert(ctx);
  CGContextSetInterpolationQuality(ctx, kCGInterpolationNone);
  CGContextScaleCTM(ctx, scale, scale);
  return ctx;
}

extern void reference_draw(CGContextRef, CGRect, CGRect, struct corner_radii, struct settings *);

// Drive the real per-frame loop. The probe owns one reference per surface
// so it can inspect the pixels after production releases the draw context.
static CGContextRef surfaces[BORDER_MAX_PIECES];
static int flushes, thaws;

CGContextRef SLWindowContextCreate(int cid, uint32_t wid, CFDictionaryRef options) {
  return CGContextRetain(surfaces[wid - 1]);
}
CGError SLSFlushWindowContentRegion(int cid, uint32_t wid, void *dirty) {
  flushes++;
  return kCGErrorSuccess;
}
CGError SLSWindowThaw(int cid, uint32_t wid) {
  thaws++;
  return kCGErrorSuccess;
}

static void render(struct args *args) {
  // Use the full and sliced production draw paths on the same pixel grid.
  struct border border = {0};
  struct settings settings = {0};
  int scale = number(args);
  settings.hidpi = scale == 2;
  settings.border_order = BORDER_ORDER_ABOVE;
  settings.border_style = *next(args);
  const char *color = next(args);
  settings.inactive_window = (struct color_style){ .stype = COLOR_STYLE_SOLID, .color = 0xffe8541b };
  if (*color == 'i') settings.inactive_window.color = 0;
  if (*color == 'a') settings.inactive_window.color = 0x80e8541b;
  if (*color == 't') settings.inactive_window.color = 0xff7dcfff;
  if (*color == 'g') {
    settings.inactive_window.stype = COLOR_STYLE_GRADIENT;
    settings.inactive_window.gradient = (struct gradient){
      color[1] == 'l' ? TL_TO_BR : TR_TO_BL, 0xffe8541b, color[2] ? 0x401c81e8 : 0xff1c81e8
    };
  } else if (*color == 'h') {
    settings.inactive_window.stype = COLOR_STYLE_GLOW;
  }
  settings.border_width = number(args);
  border.radius = number(args);
  border.inner_radius = border.radius + 1;
  border.radii = corner_radii_uniform(border.radius);
  border.radii.bottom_left = number(args);
  border.radii.bottom_right = number(args);
  // These are the local frame and path rectangle accepted by the drawing
  // helpers; display and window geometry are checked separately.
  CGRect frame = rect(args);
  border.drawing_bounds = CGRectInset(frame, settings.border_width + BORDER_PADDING,
                                            settings.border_width + BORDER_PADDING);
  int width = (int)frame.size.width * scale, height = (int)frame.size.height * scale;
  CGContextRef whole = bitmap(frame.size.width, frame.size.height, scale);
  reference_draw(whole, frame, border.drawing_bounds, border.radii, &settings);

  CGRect pieces[BORDER_MAX_PIECES];
  int count = border_layout_pieces(&border, frame, &settings, pieces);
  uint32_t *stitched = calloc((size_t)width * height, sizeof(*stitched));
  assert(stitched);
  border.num_pieces = count;
  for (int i = 0; i < count; i++) {
    border.wids[i] = i + 1;
    border.pieces[i] = pieces[i];
    surfaces[i] = bitmap(pieces[i].size.width, pieces[i].size.height, scale);
    if (*color == 'i') CGContextFillRect(surfaces[i], frame);
  }
  border_draw(&border, frame, &settings);
  assert(flushes == count && thaws == count);
  int tile_diff = 0;
  for (int i = 0; i < count; i++) {
    CGRect piece = pieces[i];
    CGContextRef part = surfaces[i];
    // Hold the raster surface constant: Quartz can round differently after
    // clipping. Map the top-left device pixel of the old renderer to this
    // tile independently of the production piece transform.
    CGContextRef expected = bitmap(piece.size.width, piece.size.height, scale);
    CGContextTranslateCTM(expected, -CGRectGetMinX(piece), CGRectGetMaxY(piece) - CGRectGetMaxY(frame));
    reference_draw(expected, frame, border.drawing_bounds, border.radii, &settings);
    uint8_t *reference = CGBitmapContextGetData(expected);
    // CGBitmapContext data is row-major from the top. Stitch each strip
    // into the top-left coordinates returned by the layout function.
    uint8_t *rows = CGBitmapContextGetData(part);
    for (int row = 0; row < CGBitmapContextGetHeight(part); row++) {
      uint32_t *actual = (uint32_t *)(rows + row * CGBitmapContextGetBytesPerRow(part));
      uint32_t *want = (uint32_t *)(reference + row * CGBitmapContextGetBytesPerRow(expected));
      for (int x = 0; x < CGBitmapContextGetWidth(part); x++) tile_diff += actual[x] != want[x];
      memcpy(stitched + ((int)piece.origin.y * scale + row) * width + (int)piece.origin.x * scale,
             actual, piece.size.width * scale * sizeof(*stitched));
    }
    CGContextRelease(expected);
    CGContextRelease(part);
  }
  uint8_t *rows = CGBitmapContextGetData(whole);
  int ink = 0, differences = 0, alpha_differences = 0, first_x = -1, first_y = -1;
  int unbacked_ink = 0, first_unbacked_x = -1, first_unbacked_y = -1, max_rgb_delta = 0;
  int max_alpha_delta = 0, midline_diff = 0;
  unsigned first_full = 0, first_stitched = 0;
  for (int y = 0; y < height; y++) {
    uint32_t *whole_row = (uint32_t *)(rows + y * CGBitmapContextGetBytesPerRow(whole));
    for (int x = 0; x < width; x++) {
      uint32_t a = whole_row[x], b = stitched[y * width + x];
      uint8_t alpha_a = ((uint8_t *)&a)[3], alpha_b = ((uint8_t *)&b)[3];
      if (alpha_a) ink++;
      if (a != b) {
        differences++;
        if (x == width / 2 || y == height / 2) midline_diff++;
        for (int channel = 0; channel < 3; channel++) {
          int delta = abs(((uint8_t *)&a)[channel] - ((uint8_t *)&b)[channel]);
          if (delta > max_rgb_delta) max_rgb_delta = delta;
        }
      }
      if (alpha_a && !alpha_b) {
        CGPoint point = CGPointMake((x + 0.5) / scale, (y + 0.5) / scale);
        bool backed = false;
        for (int i = 0; i < count; i++) backed |= CGRectContainsPoint(pieces[i], point);
        if (!backed && unbacked_ink++ == 0) {
          first_unbacked_x = x;
          first_unbacked_y = y;
        }
      }
      int alpha_delta = abs(alpha_a - alpha_b);
      if (alpha_delta > max_alpha_delta) max_alpha_delta = alpha_delta;
      if (alpha_a != alpha_b && alpha_differences++ == 0) {
        first_x = x;
        first_y = y;
        first_full = alpha_a;
        first_stitched = alpha_b;
      }
    }
  }
  printf("{\"pieces\":%d,\"ink\":%d,\"rgbaDiff\":%d,\"alphaDiff\":%d,\"maxRgbDelta\":%d,"
         "\"tileDiff\":%d,\"maxAlphaDelta\":%d,\"midlineDiff\":%d,"
         "\"firstAlphaDiff\":[%d,%d,%u,%u],\"unbackedInk\":%d,\"firstUnbacked\":[%d,%d]}\n",
         count, ink, differences, alpha_differences, max_rgb_delta,
         tile_diff, max_alpha_delta, midline_diff, first_x, first_y, first_full, first_stitched, unbacked_ink, first_unbacked_x, first_unbacked_y);
  free(stitched);
  CGContextRelease(whole);
}

static void radii(struct args *args) {
  CGRect frame = rect(args);
  struct border border = { .target_wid = target };
  border.radius = number(args);
  border.inner_radius = border.radius + 1;
  reported_radius = number(args);
  display_failure = number(args);
  if (display_failure == 3) JBSLSDisplayGetCornerRadii = NULL;
  while (args->count) {
    assert(display_count < 2);
    displays[display_count] = rect(args);
    display_radii[display_count++] = number(args);
  }
  struct window_target info = window_read_target(border.cid, border.target_wid, TARGET_UPDATE);
  assert(target_queries == 1 && radius_reads == 1);
  assert(info.tags == (WINDOW_TAG_STICKY | WINDOW_TAG_DOCUMENT) && info.level == 7);
  struct corner_radii r = border_target_corner_radii(&border, frame, info.radius);
  printf("[%.9g,%.9g,%.9g,%.9g,%.9g,%.9g,%u]\n",
         r.top_left, r.top_right, r.bottom_left, r.bottom_right, border.radius, border.inner_radius, queried_display);
}

static void target_snapshot(void) {
  reported_radius = 11;
  struct window_target move = window_read_target(0, target, TARGET_MOVE);
  assert(target_queries == 1 && radius_reads == 1);
  assert(!move.tags && !move.level);
  struct window_target proxy = window_read_target(0, target, TARGET_PROXY);
  assert(target_queries == 2 && radius_reads == 1);
  assert(proxy.tags == (WINDOW_TAG_STICKY | WINDOW_TAG_DOCUMENT));
  printf("[%.9g,%.9g,%d]\n", move.radius, proxy.radius, proxy.level);
}

static void path(struct args *args) {
  CGRect bounds = rect(args);
  struct corner_radii radii = {0};
  radii.top_left = number(args);
  radii.top_right = number(args);
  radii.bottom_left = number(args);
  radii.bottom_right = number(args);
  CGMutablePathRef path = CGPathCreateMutable();
  drawing_path_add_rounded_rect(path, bounds, radii);
  while (args->count) {
    double x = number(args), y = number(args);
    printf("%d\n", CGPathContainsPoint(path, NULL, CGPointMake(x, y), false));
  }
  CFRelease(path);
}

static void sheets(struct args *args) {
  struct border border = { .target_wid = target, .child_wid = 99 };
  int order = number(args);
  border.is_proxy = number(args);
  border.num_pieces = number(args);
  for (int i = 0; i < border.num_pieces; i++) border.wids[i] = 1 + i;
  while (args->count) {
    assert(observation_count < 31);
    struct window_observation *window = &observations[observation_count++];
    window->id = number(args);
    window->parent = number(args) ? target : target + 1;
    window->shown = number(args);
  }
  border_order_window(&border, NULL, order);
  printf("%u\n", border.child_wid);
}

static void mission(struct args *args) {
  displays[0] = CGRectMake(-400, 0, 400, 300);
  displays[1] = CGRectMake(0, 20, 500, 400);
  display_count = 2;
  while (args->count) {
    char event = *next(args);
    uint32_t id = number(args);
    if (event == '+') {
      char classification = *next(args);
      int display = number(args);
      if (!find_observation(id)) {
        assert(observation_count < 32);
        observations[observation_count++] = (struct window_observation){
          .id = id,
          .exists = true,
          .level = classification == 'l' ? 18 : 19,
          .owner = classification == 'o' ? "OtherProcess" : "WindowManager",
          .bounds = CGRectOffset(displays[display], classification == 'b' ? 1 : 0, 0),
        };
      }
      mission_control_window_created(0, id);
    } else if (event == '~') {
      mission_control_window_destroyed(0, id);
    } else if (event == '-') {
      observe(id)->exists = false;
      mission_control_window_destroyed(0, id);
    } else if (event == '!') {
      observe(id)->exists = false;
      mission_control_prune(0);
    } else {
      abort();
    }
    printf("[%d,%d,%d,%d]\n", g_mission_control_active, hides, redraws, focuses);
  }
}

int main(int argc, char **argv) {
  struct args args = { argc - 1, argv + 1 };
  const char *operation = next(&args);
  if (!strcmp(operation, "layout")) layout(&args);
  else if (!strcmp(operation, "render")) render(&args);
  else if (!strcmp(operation, "radii")) radii(&args);
  else if (!strcmp(operation, "target")) target_snapshot();
  else if (!strcmp(operation, "path")) path(&args);
  else if (!strcmp(operation, "sheets")) sheets(&args);
  else if (!strcmp(operation, "mission")) mission(&args);
  else abort();
  assert(args.count == 0);
}
