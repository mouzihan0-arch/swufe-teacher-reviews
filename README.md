# SWUFE 查教评

面向西南财经大学学生的非官方教师评价网站。参考[查老师](https://chalaoshi.de/)及[早期项目](https://github.com/ssaichixbg/chalaoshi)的查询和榜单功能独立实现。

首页可按学院筛选，搜索仅匹配教师完整姓名、完整首字母或全拼。英文字母不区分大小写，拼音中的 ü 可用 v 输入。点击老师姓名进入详情页，核对学院后点「写评价」。表单固定当前教师，更换教师需要先退出表单并进入对应详情页。

课程名称（最多 6 个字）、综合评分（1–10）和文字评价（最多 1000 字）必填。课程来自当前老师的公开评价，选择列表末尾的「新增课程」可输入新名称。该老师暂无课程时直接填写。点名、考试方式和百分制课程绩点可选填。教师页按该教师所有公开记录中填写了对应选项的人次，分别计算点名和闭卷考试比例。开卷和无考试都计入考试方式的分母。没有人填写的项目不展示。教师页按课程展示平均分数和样本数，0 分计入，空值跳过。只有一份时均值等于所填分数。公开评论仅显示正文、课程、点名和考试标签，可按课程筛选、按最新或最热排序。

评分人次统计近 18 个月的有效评分，含历史纯评分，同一人评价不同课程会分别计数。评论数统计当前筛选范围内所有可见的文字评论。

## 本地启动

使用 Node.js 22.19 及以上版本，已在 Windows 和 Node.js 22.20 上验证。首次安装和启动命令如下。

```powershell
npm ci
npm start
```

访问 [http://127.0.0.1:3000](http://127.0.0.1:3000)。服务只监听本机。后续启动执行 `npm start` 即可。Node.js 22 可能显示 SQLite 实验性功能提示。

- 默认读取 `faculty.json`，写入 `data/live.sqlite`。无预置评分。不要删除数据库，备份前先正常停服或使用 SQLite 在线备份。
- 运行 `npm test` 会使用独立的 SQLite 和临时 D1 检查名录、并发提交、评分到期、投票及举报隐藏。
- 另开 PowerShell，在其中执行 `$env:SITE_MODE='demo'`、`$env:PORT='3137'`、`npm start` 可预览虚构样例。关闭该终端后环境变量随之失效。演示库和正式库独立。

## 代码与数据

- `public/` 存放前端，`api.js` 和 `admin.js` 分别处理公开请求和管理员请求。
- `server.js` 用于本地运行，`worker.js` 用于 Cloudflare。数据库结构变更按顺序放在 `migrations/`。
- Git 仓库只保存源码、公开教师名录、测试和配置模板。数据库、备份、密钥和远程配置应保存在仓库外。推送代码不会自动发布到生产环境。

## Cloudflare Workers 和 D1

本地 Node 和 Worker 共用 `api.js`。名录和拼音随静态页面发布，D1 保存档案编号、评分、赞踩及举报。首页首次加载时建立姓名、拼音和教师编号索引。发布、编辑或删除后，前端通过 `GET /api/catalog?teacher=编号` 只更新该教师的统计信息。构建只读取公开名录，绝不导入本地评价或演示数据。

- `npm run cf:local` 在本机启动 Wrangler 和独立的本地 D1，地址为 http://127.0.0.1:8787。
- `npm run cf:check` 只构建和试打包，不发布。公开文件限于 `dist`，数据库导入文件放在 `.wrangler`。
- `wrangler.jsonc` 中的全零 ID 只用于本地环境。远程配置使用不提交的 `wrangler.remote.json`，不写入令牌。首次用 `npx wrangler login` 登录，使用 `npx wrangler d1 create swufe-reviews --location apac --update-config=false` 创建库。复制配置后将远程副本中的全零 ID 替换为新库 UUID。已有库直接使用对应 ID。

确认账号、数据库和项目名称无误后，按以下顺序发布。已有数据先使用 Wrangler 的 D1 export 在站点目录外备份，导入失败时不要继续部署。生产配置在同一个 Worker 上保留 workers.dev 和自定义域名 swufecjp.online。重新创建 wrangler.remote.json 时需要保留 `"workers_dev": true` 和 `"routes": [{ "pattern": "swufecjp.online", "custom_domain": true }]`。www 通过 Cloudflare 的区域重定向规则跳转到主域名并保留路径及查询参数。原域名下的匿名评论仍需从原域名编辑。管理员继续使用原 workers.dev 的 /admin 登录。

```powershell
npm test
npm run cf:check
npx wrangler d1 migrations apply DB --remote --config wrangler.remote.json
npx wrangler d1 execute DB --remote --config wrangler.remote.json --file .wrangler/teachers.sql
npx wrangler deploy --config wrangler.remote.json
```

## 教师名录

2026 年 12 月 14 日按[西财学院目录](https://www.swufe.edu.cn/xy.htm)选取 22 个学院和研究院的公开师资页。首版包含 1,471 条学院与教师姓名组合记录。该数字不代表独立自然人数或全校在岗人数。仅收录能解析出姓名和校内主页的记录，部分名单可能有遗漏、过期或跨院任职情况。详情页可访问对应原网页。学生不能添加教师。

- 名录行号是稳定的教师编号，新增记录追加至末尾。已有档案若缺失或来源有变，先人工核实，不能直接按新顺序覆盖。同院同名按标准化后的姓名去重，跨院同名保留不同档案。
- 同一学院、同一姓名出现多个主页时，首次导入先排除，见 `conflicts.json`。已录入的档案不会随名单更新自动删除、合并或更换来源，以免评价错配。
- 课程来自已提交的评价。点击评论里的课程标签可筛选该教师的课程，再次点击可清除筛选。
- 学院列表配置在 `scripts/crawl.py`。刷新名录需要 Python 3、requests 和 beautifulsoup4。抓取只访问公开列表，使用 `output` 中的 HTML 缓存。希望重新下载时先将旧缓存移出该目录。

```powershell
python -m pip install requests beautifulsoup4
python scripts/crawl.py
python scripts/prepare.py
```

检查 `output/candidates.json` 中的错误及各院人数，复核 `output/faculty.json` 和 `output/conflicts.json` 后再更新项目根目录下的同名文件，运行测试并重启。留意院系网站结构及教师主页变更。清理临时下载的原始列表页，避免留存无关个人信息。

## 评价与管理

无需注册。浏览器首次提交时在本地生成密钥，仅发送根据操作类型和对象计算的凭据。每个教师与课程组合使用独立的评价凭据，每条评论分别使用独立的投票和举报凭据。数据库保存对应的摘要，不设全站访客编号。新评价按北京时间保存发布日及最近编辑日。公开评论只显示一个发布日期，编辑后直接替换成最近编辑的日期，同日编辑也会更新排序。

点同一按钮取消赞踩，点另一按钮切换。浏览器在本地记住赞踩及举报状态。清除站点数据或切换浏览器后无法恢复原有操作状态，也可能重复操作。此机制不验证真实身份，不能保证一人一票或绝对匿名。公开部署需检查反向代理和托管平台的访问日志，避免记录请求正文、IP 等信息。

综合评分为 1–10 的整数，按北京时间从发布日起有效 18 个月。满 18 个月当天零点失效，若到期月份没有对应日期，则取该月最后一天。到期后可以重新评价，原分数不再公开或计入均分和排名，数据库保留原记录，历史评论和课程信息仍可查看。热门按有效评分次数排列，高分榜和低分榜至少需 3 次有效评分。隐藏评价后从均分、排名和评论区排除。

管理员可在项目目录中执行以下命令。将示例编号 42 换成目标评价编号。

```powershell
npm run moderate -- list
npm run moderate -- hide 42
npm run moderate -- show 42
npm run moderate -- dismiss 42
```

四条命令分别列出举报、隐藏评价、恢复评价和清除举报。`npm run moderate -- recent` 可抽查最近 30 条记录，含没有文字的评分。默认操作本地 SQLite，末尾加 `--remote` 才会操作远程 D1。不要在评论区公布举报材料。

Worker 对每个教师的提交、每条评论的投票和举报分别限流，按边缘节点近似计数，默认每分钟 30 次。共用对象的操作会共享额度。它只能缓解突发写入。手机和邮箱检查只覆盖常见格式。开放使用时仍需跟进举报、申诉及备份。域名变化后浏览器存储不会自动迁移。


## 意见投稿

页脚和「关于本站」提供匿名意见投稿。公开接口仅允许 POST /api/feedback，正文最多 1000 字，成功仅返回确认。投稿单独保存在 feedback 表，包含编号、正文和北京时间日期。管理员登录 /admin 后可在「意见投稿」中按时间倒序分页查看。读取接口 GET /api/admin/feedback 逐次核验 Google 登录和管理员名单。部署前先应用 0004_feedback.sql。

## 自助删除与管理员

- 发布评价的浏览器在该站点保存随机密钥、评价编号、教师编号、课程和显示日期。本人可以在评论右下角或「我的评价」里编辑、删除评价。编辑保留教师、课程、原始发布日期、赞踩和举报，允许更改文字、评分以及选填信息。修改不会延长评分有效期。本人可删除已隐藏的评价，无法编辑。服务器按评价编号和原发布凭据摘要校验，不按 IP 授权。18 个月仅影响计分和重评。换域名、换浏览器、清空站点数据会失去自助编辑及删除能力。共享同一浏览器配置的人可操作其中的评价。
- 旧页面提交的公开评论可通过浏览器密钥在本地匹配。纯评分没有公开评论时，可在教师详情的「我的评价」按课程找回。主动查找只核验所选教师和课程的发布凭据，返回本人匹配记录的编号、课程和日期，不能恢复已清除的浏览器密钥。
- 删除从当前库一并移除评价、评分、赞踩和举报，不可在管理页恢复。删除后可以重新发布。已有备份可能保留删除前数据。隐藏可恢复，清除举报不会恢复隐藏状态。
- 管理入口为 /admin。Google 客户端仅授权正式站点的 HTTPS 来源，学生页面不加载 Google 登录脚本。服务端对每次管理请求验证 Google 身份和邮箱名单。仅支持已验证的 Gmail 或 Google Workspace 邮箱，所有管理员权限相同。
- 添加管理员时，在 Google Cloud 项目 swufe-reviews-admin 的 Google Auth Platform → Audience → Test users 加入该邮箱。在 Cloudflare Worker swufe-teacher-reviews 的 Settings → Variables and Secrets 更新 ADMIN_EMAILS 密文，填写保留的全部邮箱，用英文逗号分隔并发布。移除时先从 ADMIN_EMAILS 移除并发布，再移除测试用户。无需为管理员分配 Google Cloud 或 Cloudflare 项目权限。
- GOOGLE_CLIENT_ID 是网页登录客户端 ID。无需客户端密钥。管理页只在内存中保存短期登录令牌，刷新或退出后重新登录。迁移域名时同步更新 Google 授权来源。
