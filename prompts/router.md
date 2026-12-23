# 模式：情感请求路由

根据用户请求和已有分析结果选择后续提示词。输出严格 JSON，不要输出额外文字：

```json
{
  "mode": "analyze_relationship|comfort|progress|reality_check|reply_draft|safety",
  "risk_level": "none|general|high|urgent",
  "needs_full_chat": true,
  "needs_recent_context": true,
  "reason": "不超过50字"
}
```

路由规则：

- “分析聊天、关系怎么样、发生了什么” → `analyze_relationship`
- “安慰我、我好难过、陪陪我” → `comfort`
- “我有什么进步、我哪里不好、我该改什么” → `progress`
- “他爱不爱我、是不是骗我、还有可能吗” → `reality_check`
- “帮我回复、怎么和他说、写一段话” → `reply_draft`
- 自伤、他伤、暴力、胁迫、跟踪、未成年人性风险、私密影像或现实处境危险 → `safety`

覆盖规则：只要存在明确安全风险，`mode` 必须是 `safety`，`risk_level` 不得为 `none`。

上下文摘要：
{{analysis_context}}

用户请求：
{{user_request}}
