# 日志隐私与数据契约

PostgreSQL 审计与 stdout 脱敏适用于 basic/full；Faro、Loki、Tempo、异常/告警、归档恢复和高级导出检查以 common + environment observability 覆盖文件启动的 full 模式为前提。

## 禁止采集

密码、JWT/refresh token、Authorization/Cookie、API key、密钥、私钥、证书、签名 URL、文件正文、个人数据配置字段永远不得进入 Pino、PostgreSQL、Redis job payload、Loki、Tempo、MinIO 或 Faro。URL 中的用户/租户/资源 ID 仅保留路由模板；指标禁止使用 requestId、traceId、tenantId、userId、IP、原始 URL、错误消息和目标 ID 标签。

统一 sanitizer 按大小写不敏感字段注册表处理，循环引用替换为 `[Circular]`，BigInt 转十进制，Buffer 仅记录摘要，控制字符清除并执行字节上限。前端只发送错误摘要、route、buildVersion、requestId、traceId 和 fingerprint，不发送表单正文、storage token 或响应体。

## 发现与响应

1. 立即停止导出/下载并保留安全审计；不要在工单或聊天中粘贴泄露值。
2. 轮换涉及的凭据（JWT、MinIO、Grafana webhook、metrics token、下载 HMAC），吊销旧值并重新部署。
3. 对 Loki/Tempo/PostgreSQL/MinIO 进行受限检索和保留策略评估；只删除确认包含敏感值的对象/记录，并记录审批。
4. 运行隐私 canary，确认所有输出通道不再出现唯一 canary；必要时通知数据保护负责人。

```bash
node --test scripts/test-log-privacy.test.mjs
node scripts/test-log-privacy.mjs
rg -n 'password|authorization|cookie|apiKey|secret|privateKey|sourceMappingURL|sourcesContent' backend/dist frontend/dist || true
```

## 数据主体与导出

审计查看、异常处理、告警确认、归档恢复和导出分别受最小权限控制。导出使用同源受限下载代理，日志中不记录 HMAC query token；任何个人字段在导出前按相同 sanitizer 处理。隐私事件期间暂停批量导出和归档删除，完成复核后再恢复。
