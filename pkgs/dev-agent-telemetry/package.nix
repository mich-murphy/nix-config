{
  lib,
  bash,
  curl,
  git,
  jq,
  opentelemetry-collector-contrib,
  runCommand,
  symlinkJoin,
  writeShellApplication,
  writeShellScriptBin,
  formats,
}:
let
  port = 14318;
  keychainService = "honeycomb-bsncraft-dev-agent";
  owner = "bsncraft";
  repositories = [
    "businesscraft"
    "infra"
  ];
  events = [
    "user_prompt"
    "api_request"
    "api_error"
    "api_refusal"
    "api_retries_exhausted"
    "tool_decision"
    "tool_result"
  ];
  resourceKeys = [
    "service.version"
    "bsn.linear.issue"
    "bsn.agent.session"
    "vcs.ref.head.name"
  ];
  eventKeys = resourceKeys ++ [
    "event.name"
    "event.timestamp"
    "event.sequence"
    "session.id"
    "prompt.id"
    "app.version"
    "vcs.owner.name"
    "vcs.repository.name"
    "model"
    "canonical_model"
    "effort"
    "speed"
    "query_source"
    "input_tokens"
    "output_tokens"
    "cache_read_tokens"
    "cache_creation_tokens"
    "cache_creation_5m_tokens"
    "cache_creation_1h_tokens"
    "cost_usd"
    "cost_usd_micros"
    "duration_ms"
    "ttft_ms"
    "request_status"
    "status_code"
    "attempt"
    "context_window_size"
    "tool_name"
    "success"
    "error_type"
    "decision"
    "decision_source"
    "tool_source"
    "tool_input_size_bytes"
    "tool_result_size_bytes"
    "prompt_length"
  ];
  quoted = values: lib.concatMapStringsSep ", " (value: ''"${value}"'') values;
  anyOf =
    key: values:
    lib.concatMapStringsSep " or " (value: ''log.attributes["${key}"] == "${value}"'') values;

  config = (formats.yaml { }).generate "dev-agent-collector.yaml" {
    receivers.otlp.protocols.http.endpoint = "127.0.0.1:${toString port}";
    processors = {
      memory_limiter = {
        check_interval = "1s";
        limit_mib = 128;
      };
      "filter/sessions" = {
        error_mode = "propagate";
        logs.log_record = [
          ''not (log.attributes["vcs.owner.name"] == "${owner}" and (${anyOf "vcs.repository.name" repositories}))''
          "not (${anyOf "event.name" events})"
        ];
      };
      "transform/metadata" = {
        error_mode = "propagate";
        log_statements = [
          "keep_keys(resource.attributes, [${quoted resourceKeys}])"
          ''set(resource.attributes["service.name"], "businesscraft-dev-agent")''
          "keep_keys(log.attributes, [${quoted eventKeys}])"
        ];
      };
      batch = { };
    };
    exporters."otlp_http/honeycomb" = {
      endpoint = "https://api.honeycomb.io";
      headers.x-honeycomb-team = "\${env:HONEYCOMB_API_KEY}";
    };
    service = {
      telemetry.metrics.level = "none";
      pipelines.logs = {
        receivers = [ "otlp" ];
        processors = [
          "memory_limiter"
          "filter/sessions"
          "transform/metadata"
          "batch"
        ];
        exporters = [ "otlp_http/honeycomb" ];
      };
    };
  };

  collector = writeShellApplication {
    name = "dev-agent-collector";
    text = ''
      if ! HONEYCOMB_API_KEY=$(/usr/bin/security find-generic-password -s ${keychainService} -w); then
        echo "dev-agent-collector: no Honeycomb ingest key in the keychain item ${keychainService}" >&2
        exit 1
      fi
      export HONEYCOMB_API_KEY
      exec ${lib.getExe opentelemetry-collector-contrib} --config ${config}
    '';
  };

  wrapClaude =
    claude:
    symlinkJoin {
      name = "claude-code-with-telemetry-${lib.getVersion claude}";
      paths = [ claude ];
      postBuild = ''
        rm $out/bin/claude
        cat > $out/bin/claude <<'EOF'
        #! ${lib.getExe bash}
        attributes=()
        if branch=$(${lib.getExe git} symbolic-ref --quiet --short HEAD 2>/dev/null) && [[ $branch =~ ^[A-Za-z0-9._/-]+$ ]]; then
          attributes+=("vcs.ref.head.name=$branch")
          if [[ ''${branch,,} =~ eng-([0-9]+) ]]; then
            attributes+=("bsn.linear.issue=ENG-''${BASH_REMATCH[1]}")
          fi
        fi
        if [[ ''${PI_SESSION_ID:-} =~ ^[A-Za-z0-9-]+$ ]]; then
          attributes+=("bsn.agent.session=$PI_SESSION_ID")
        fi
        if [ ''${#attributes[@]} -gt 0 ]; then
          joined=$(IFS=,; printf %s "''${attributes[*]}")
          export OTEL_RESOURCE_ATTRIBUTES="''${OTEL_RESOURCE_ATTRIBUTES:+$OTEL_RESOURCE_ATTRIBUTES,}$joined"
        fi
        export CLAUDE_CODE_ENABLE_TELEMETRY=1
        export OTEL_LOGS_EXPORTER=otlp OTEL_METRICS_EXPORTER=none OTEL_TRACES_EXPORTER=none
        export OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/protobuf
        export OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://127.0.0.1:${toString port}/v1/logs
        export OTEL_METRICS_INCLUDE_REPOSITORY=true OTEL_METRICS_INCLUDE_VERSION=true OTEL_METRICS_INCLUDE_ACCOUNT_UUID=false
        export OTEL_LOG_USER_PROMPTS=0 OTEL_LOG_ASSISTANT_RESPONSES=0 OTEL_LOG_TOOL_DETAILS=0 OTEL_LOG_TOOL_CONTENT=0
        unset OTEL_LOG_RAW_API_BODIES
        exec -a "$0" ${claude}/bin/claude "$@"
        EOF
        chmod +x $out/bin/claude
      '';
      inherit (claude) meta;
      passthru = claude.passthru or { } // {
        version = lib.getVersion claude;
      };
    };

  fixture = builtins.toFile "claude-code-logs.json" (
    builtins.toJSON {
      resourceLogs = [
        {
          resource.attributes = [
            (string "user.email" "sentinel-email")
            (string "host.arch" "arm64")
            (string "service.name" "claude-code")
            (string "service.version" "2.1.351")
            (string "bsn.linear.issue" "ENG-1945")
          ];
          scopeLogs = [
            {
              scope.name = "com.anthropic.claude_code.events";
              logRecords = [
                (record "api_request" "businesscraft" [
                  (string "prompt" "sentinel-prompt")
                  (string "model" "claude-opus-5-5")
                  (double "cost_usd" 0.25)
                  (int "input_tokens" 1200)
                ])
                (record "tool_result" "infra" [
                  (string "tool_name" "Bash")
                  (string "tool_parameters" "sentinel-tool")
                  (bool "success" true)
                ])
                (record "assistant_response" "businesscraft" [ (string "response" "sentinel-response") ])
                (record "api_request" "other-repository" [ (double "cost_usd" 9.0) ])
                {
                  body.stringValue = "claude_code.hook_registered";
                  attributes = [ (string "event.name" "hook_registered") ];
                }
              ];
            }
          ];
        }
      ];
    }
  );
  string = key: value: {
    inherit key;
    value.stringValue = value;
  };
  double = key: value: {
    inherit key;
    value.doubleValue = value;
  };
  int = key: value: {
    inherit key;
    value.intValue = toString value;
  };
  bool = key: value: {
    inherit key;
    value.boolValue = value;
  };
  record = event: repository: attributes: {
    body.stringValue = "claude_code.${event}";
    attributes = [
      (string "event.name" event)
      (string "user.email" "sentinel-email")
      (string "user.id" "sentinel-user")
      (string "organization.id" "sentinel-organization")
      (string "vcs.owner.name" owner)
      (string "vcs.repository.name" repository)
      (string "vcs.repository.url.full" "https://github.com/${owner}/${repository}")
      (string "session.id" "session-1")
    ]
    ++ attributes;
  };

  fakeClaude = writeShellScriptBin "claude" ''
    env | grep -E '^(OTEL_|CLAUDE_CODE_ENABLE_TELEMETRY=)' | sort
  '';
in
collector.overrideAttrs (previous: {
  passthru = previous.passthru or { } // {
    inherit config wrapClaude port;
    tests = {
      redaction =
        runCommand "dev-agent-telemetry-redaction"
          {
            nativeBuildInputs = [
              curl
              jq
              opentelemetry-collector-contrib
            ];
          }
          ''
            test_port=47318
            cat > overrides.yaml <<EOF
            receivers:
              otlp:
                protocols:
                  http:
                    endpoint: 127.0.0.1:$test_port
            exporters:
              file/out:
                path: $PWD/out.json
            service:
              pipelines:
                logs:
                  exporters: [file/out]
            EOF
            otelcol-contrib --config ${config} --config file:$PWD/overrides.yaml > collector.log 2>&1 &
            pid=$!
            for _ in $(seq 1 50); do
              curl -sf -o /dev/null -X POST -H 'Content-Type: application/json' --data-binary @${fixture} \
                http://127.0.0.1:$test_port/v1/logs && break
              sleep 0.2
            done
            kill -TERM $pid
            wait $pid || true
            cat collector.log
            if grep -q sentinel out.json; then
              echo "identity or content reached the exporter"
              exit 1
            fi
            jq -e -s '
              [.[].resourceLogs[]] as $resources
              | [$resources[].scopeLogs[].logRecords[]] as $records
              | ($records | length) == 2
              and ([$records[] | .attributes[] | select(.key == "event.name") | .value.stringValue] | sort) == ["api_request", "tool_result"]
              and ([$records[] | .attributes[].key] - ${builtins.toJSON eventKeys} | length) == 0
              and ([$resources[].resource.attributes[].key] | unique) == ["bsn.linear.issue", "service.name", "service.version"]
              and ([$resources[].resource.attributes[] | select(.key == "service.name") | .value.stringValue] | unique) == ["businesscraft-dev-agent"]
            ' out.json
            touch $out
          '';
      wrapper =
        runCommand "dev-agent-telemetry-wrapper"
          {
            nativeBuildInputs = [ git ];
          }
          ''
            export HOME=$PWD
            git init -q -b eng-1945-agent-sessions repository
            cd repository
            PI_SESSION_ID=0b5c3a2e-1d4f-4a6b-9c8d-7e6f5a4b3c2d OTEL_LOG_USER_PROMPTS=1 OTEL_LOG_RAW_API_BODIES=1 \
              ${wrapClaude fakeClaude}/bin/claude > env.txt
            cat env.txt
            grep -qx 'OTEL_RESOURCE_ATTRIBUTES=vcs.ref.head.name=eng-1945-agent-sessions,bsn.linear.issue=ENG-1945,bsn.agent.session=0b5c3a2e-1d4f-4a6b-9c8d-7e6f5a4b3c2d' env.txt
            grep -qx 'OTEL_LOG_USER_PROMPTS=0' env.txt
            grep -qx 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://127.0.0.1:${toString port}/v1/logs' env.txt
            grep -qx 'CLAUDE_CODE_ENABLE_TELEMETRY=1' env.txt
            if grep -q '^OTEL_LOG_RAW_API_BODIES=' env.txt; then
              exit 1
            fi
            touch $out
          '';
    };
  };
  meta = previous.meta or { } // {
    description = "Local collector that sends development agent session metadata to Honeycomb";
    platforms = lib.platforms.unix;
    mainProgram = "dev-agent-collector";
  };
})
