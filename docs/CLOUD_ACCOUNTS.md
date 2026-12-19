# Cloudflare 与 ChatGPT 登录

## 登录、合并与换设备

1. 在 [时间规划器](https://icebearhound.github.io/TimeScheduler/) 选择 **用户 → 云同步**，用已开通的 Cloudflare 或 ChatGPT 账号登录。核对当前设备和云端的日程数量，再点 **合并并开启同步**。取消不会上传或覆盖日程。
2. 若要将两种登录方式关联起来，先让其他设备完成同步，再在当前设备点 **绑定 ChatGPT** 或 **绑定 Cloudflare**。当前账号登录已超过 15 分钟时，先重新验证。在另一个平台授权后，核对两边身份和合并预览。双方对同一字段的修改不一致时，选择优先保留的一方，独立的新增仍会保留。确认 **合并并绑定** 后，两个身份都可以访问整份日程。不能自行解除绑定。
3. 其他设备会退出旧会话。登录任一已绑定的账号即可恢复。退出不会清空本机日程；换账号前请留意预览，避免把上一个账号的日程带到新账号。

相同邮箱不会触发自动绑定。按日程 ID 合并，分别创建的同名日程仍是两项。预览后若任一账号已有更新，绑定会停止，请取消、重新同步并再次预览。不同设备日常同步时遇到冲突，按[同步冲突说明](WEB_ACCOUNT_SYNC.md)处理。

合并前，本机加密保存备份。在操作绑定的浏览器上，打开 **云同步 → 导出合并前备份**，选择要导出的版本。下载的 JSON 是明文，请妥善保管。需要恢复时可先退出同步，在 **设置 → 数据备份 → 恢复备份** 中打开文件。清除网站数据会删除浏览器中的备份。恢复日程不会解除账号绑定。

GitHub / Gitee 仓库同步与这项服务是两种存储方式。要迁移，先同步仓库并导出完整备份，退出仓库账号，再用新方式登录并确认合并。旧仓库不会自动更新或删除。

## 网站运营者：开通登录

1. 在 `worker/cloud.jsonc` 核对 `APP_URL`（含项目路径和末尾斜线），运行 `npm run deploy:cloud`。该 Worker 使用 SQLite Durable Object，独立于 GitHub/Gitee 授权服务。首次部署无需提供 OAuth 配置。后续部署保留同一 Worker、存储绑定和迁移记录。
2. 在下表对应的平台为 TimeScheduler 注册网站客户端。使用授权码、PKCE S256、无客户端密钥的客户端（token endpoint authentication 为 `none`）。回调须精确匹配；自建服务将下方域名替换为自己的实际地址。

| 平台 | 申请范围 | 回调 | Worker 变量 |
| --- | --- | --- | --- |
| [Cloudflare OAuth clients](https://dash.cloudflare.com/?to=/:account/oauth-clients) | 仅 User Details Read（`user-details.read`），设为必需 | `https://time-scheduler-cloud.campuslink-pairing.workers.dev/callback/cloudflare` | `CF_LOGIN_CLIENT_ID` |
| [OpenAI OAuth apps](https://platform.openai.com/oauth-apps) | 网站身份登录，`openid profile email` | `https://time-scheduler-cloud.campuslink-pairing.workers.dev/callback/chatgpt` | `OPENAI_CLIENT_ID` |

3. 在 Cloudflare **Workers & Pages → time-scheduler-cloud → Settings → Variables and Secrets** 中填写对应的 Client ID 并部署。可以先开通一种。只有选择了支持 `client_secret_post` 的机密客户端时，才需要额外在 Worker 中以 Secret 设置 `CF_LOGIN_CLIENT_SECRET` 或 `OPENAI_CLIENT_SECRET`。不要把密钥填入前端、Git 仓库或聊天。
4. GitHub Actions 的仓库变量 `VITE_CLOUD_SERVICE_URL` 填 Worker 的 HTTPS 根地址（不含回调路径），运行 **Deploy to GitHub Pages**。前端打开云同步面板时会查询 [服务配置](https://time-scheduler-cloud.campuslink-pairing.workers.dev/config)；只更改 Worker 上的 Client ID 不需要重新构建网页。配置值为 true 表示存在客户端标识，仍需在平台实际完成一次登录来验证权限和回调。

**谁能登录？** Cloudflare 的客户端认证方式与可见范围是两项设置。先用私有可见范围为所属账号成员测试；面向其他用户前需要验证网站域名，详见 [Cloudflare 客户端注册](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/)。[OpenAI 的网站登录](https://developers.openai.com/siwc/request-client-id) 目前仅向部分合作方开放。若组织未开通 OAuth apps，可[申请加入候补名单](https://openai.com/form/sign-in-with-chatgpt-interest/)。新客户端先限所属组织成员测试，对外开放还需通过审核并发布。ChatGPT 订阅和 OpenAI API Key 不能代替客户端。

## 数据和运行检查

- Cloudflare、ChatGPT 只负责核验身份。日程、分组、事件链、类型和学期日期存放在网站运营者的 Cloudflare 存储中，单份存档上限为 10 MiB。运营者可读取内容，服务不提供端到端加密。不开启同步就不会上传日程。
- 服务以平台、客户端和平台账号标识确定身份，保存显示标签、会话摘要和版本号。更换 Client ID 会改变身份对应关系，迁移前应导出备份。授权码和绑定凭证短期有效，平台访问令牌不持久化。浏览器加密保存本服务的会话，有效期 30 天。
- 绑定会在一次存储事务中核验当前会话、两份版本、另一个身份的短期凭证，再更新共享存档、移动身份、撤销其他会话并移除另一份旧存档。没有客户端配置时不接受该平台登录。停用客户端不会删除已有存档。
- 本地运行 `npm run check`、`npm test` 和 `npm run test:cloud`。线上验收时用两个独立浏览器分别登录、各新增一项测试日程，先取消一次绑定再确认；检查另一端会话失效，重新用两种身份登录均可恢复两项日程。
