'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const files = [
  "test_import_text.js",
  "test_theme_icons.js",
  "test_advisor_search.js",
  "test_care_detection.js",
  "test_care_service.js",
  "test_completion_alerts.js",
  "test_recent_stats.js",
  "test_report_scope.js",
  "test_session_stats.js",
  "test_charts.js",
  "test_chat_visuals.js",
  "test_portrait_model.js",
  "test_advisor_prompt.js",
  "test_advisor_service.js",
  "test_dialog_context.js",
  "test_local_ai_runtime.js",
  "test_local_ai_stream_timeouts.js",
  "test_local_app.js",
  "test_local_conversation_stats.js",
  "test_local_evidence.js",
  "test_home_report_details.js",
  "test_home_report_mapping.js",
  "test_home_chat.js",
  "test_stream_markdown.js",
  "test_chat_map.js",
  "test_home_report_skeleton.js",
  "test_home_analysis_progress.js",
  "test_echo_simulation.js",
  "test_private_session_delete_state.js",
  "test_source_failure_notice.js",
  "test_analysis_failure_phases.js"
];
for (const file of files) {
  const result = spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status || 1;
    break;
  }
}
