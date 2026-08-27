const dryRun = process.argv.includes('--dry-run') || process.env.WECHAT_UPLOAD_DRY_RUN !== 'false'
if (!dryRun && !process.env.WECHAT_PRIVATE_KEY) throw new Error('WECHAT_PRIVATE_KEY 未配置')
console.log(dryRun ? '微信上传 dry-run：未执行外部上传。' : '微信上传配置已就绪。')
