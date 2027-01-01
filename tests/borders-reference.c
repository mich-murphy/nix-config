// Compile against the source *before* border-strips.patch. Keep both versions
// of border.c separate: the patch changes the layout of struct border.
#include "border.c"

CGError SLSFlushWindowContentRegion(int cid, uint32_t wid, void *dirty) { return kCGErrorSuccess; }
CGError SLSWindowThaw(int cid, uint32_t wid) { return kCGErrorSuccess; }

void reference_draw(CGContextRef context, CGRect frame, CGRect bounds,
                    struct corner_radii radii, struct settings *settings) {
  struct border border = { .context = context, .drawing_bounds = bounds, .radii = radii };
  border_draw(&border, frame, settings);
}
