# 海丰基地官网部署流程

本文档用于把 `website` 目录中的全栈官网部署到自己的服务器。项目是单体 Node.js 服务：同一个进程同时提供公开网站、隐藏后台、API、SQLite 数据库和上传资源。

## 1. 项目结构

```text
website/
  server.js                 # 启动入口
  src/                      # 后端代码
  public/                   # 前端页面、样式、脚本、默认图片
  data/                     # SQLite 数据库目录，生产环境会生成 site.db
  uploads/                  # 后台上传的图片和视频
  docs/DEPLOYMENT.md        # 本部署文档
  .env.example              # 环境变量模板
```

默认后台路径是：

```text
/manage-haifeng2026
```

生产环境建议把 `ADMIN_PATH` 改成不容易猜到的路径，例如 `/manage-xxxx-2026`。系统不会自动开放 `/admin`。

## 2. 服务器准备

推荐环境：

```bash
Ubuntu 22.04/24.04
Node.js 20 或更高版本
Nginx
PM2
```

安装 Node.js、Nginx、PM2：

```bash
sudo apt update
sudo apt install -y nginx curl build-essential
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
node -v
npm -v
pm2 -v
```

## 3. 上传项目

把本机的 `H:\BaseIP\website` 上传到服务器，例如放在：

```text
/var/www/haifeng-website
```

可以使用 `scp`、SFTP、宝塔面板文件管理器或 Git。示例：

```bash
sudo mkdir -p /var/www/haifeng-website
sudo chown -R $USER:$USER /var/www/haifeng-website
```

上传后进入目录：

```bash
cd /var/www/haifeng-website
npm install --omit=dev
```

## 4. 配置环境变量

复制模板：

```bash
cp .env.example .env
nano .env
```

生产环境示例：

```env
PORT=8080
HOST=127.0.0.1
PUBLIC_ORIGIN=http://你的服务器IP
ADMIN_PATH=/manage-haifeng2026
SESSION_SECRET=请替换成至少32位的随机字符串
SUPER_ADMIN_PHONE=13800000000
SUPER_ADMIN_NICKNAME=SuperAdmin
SUPER_ADMIN_PASSWORD=请替换成强密码
DATABASE_PATH=./data/site.db
UPLOAD_DIR=./uploads
MAX_UPLOAD_BYTES=629145600
DIFY_API_BASE_URL=https://api.dify.ai/v1
DIFY_API_KEY=
DIFY_USER_PREFIX=haifeng-web
```

关键说明：

- `HOST=127.0.0.1`：让 Node 服务只监听本机，由 Nginx 对外代理，更安全。
- `PUBLIC_ORIGIN`：用 IP 访问时填 `http://服务器IP`；配置域名后改为 `https://你的域名`。
- `ADMIN_PATH`：后台入口路径。改完后用新路径访问后台。
- `SESSION_SECRET`：必须至少 32 个字符，建议用随机字符串。
- `SUPER_ADMIN_PHONE` 和 `SUPER_ADMIN_PASSWORD`：第一次启动时会生成最高权限管理员。数据库里已经存在超级管理员后，修改这里不会覆盖原账户。
- `DIFY_API_BASE_URL`：Dify API 地址，通常为 `https://api.dify.ai/v1`。
- `DIFY_API_KEY`：Dify 应用 API Key，只能放在服务器 `.env`，不要写进前端代码。
- `DIFY_USER_PREFIX`：发送给 Dify 的用户标识前缀，系统会追加访问者 IP。

生成随机 `SESSION_SECRET`：

```bash
openssl rand -base64 48
```

## 5. 首次启动

```bash
mkdir -p data uploads
npm start
```

看到服务启动后，浏览器访问：

```text
http://服务器IP:8080/
http://服务器IP:8080/manage-haifeng2026
```

确认可以登录后台后，按 `Ctrl+C` 停止临时运行。

## 6. 使用 PM2 常驻运行

```bash
pm2 start server.js --name haifeng-website
pm2 save
pm2 startup
```

查看状态和日志：

```bash
pm2 status
pm2 logs haifeng-website
```

重启：

```bash
pm2 restart haifeng-website
```

停止：

```bash
pm2 stop haifeng-website
```

## 7. Nginx 通过 IP 访问

新建配置：

```bash
sudo nano /etc/nginx/sites-available/haifeng-website
```

写入：

```nginx
server {
    listen 80;
    server_name _;

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

启用配置：

```bash
sudo ln -s /etc/nginx/sites-available/haifeng-website /etc/nginx/sites-enabled/haifeng-website
sudo nginx -t
sudo systemctl reload nginx
```

此时访问：

```text
http://服务器IP/
http://服务器IP/manage-haifeng2026
```

## 8. 后续绑定域名和 HTTPS

域名解析：

```text
A 记录 -> 服务器公网 IP
```

修改 Nginx：

```nginx
server_name example.com www.example.com;
```

把 `.env` 中的 `PUBLIC_ORIGIN` 改成：

```env
PUBLIC_ORIGIN=https://example.com
```

重启应用：

```bash
pm2 restart haifeng-website
sudo nginx -t
sudo systemctl reload nginx
```

安装 HTTPS 证书：

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d example.com -d www.example.com
```

## 9. 后台使用流程

1. 打开后台隐藏路径，例如 `http://服务器IP/manage-haifeng2026`。
2. 使用 `.env` 中配置的 `SUPER_ADMIN_PHONE` 和 `SUPER_ADMIN_PASSWORD` 登录。
3. 在“内容管理”中修改首页、基地介绍、课程、环境、新闻、联系信息等前端展示内容。
4. 在“媒体资源”中上传图片或视频，复制返回的资源地址后填入内容图片字段。
5. 最高权限管理员可以进入“账户管理”，创建普通管理员、禁用账号、重置密码。
6. 在“问题反馈”中查看用户提交的问题。导出选中的未处理问题后，系统会自动把这些问题标记为当前账号已处理，并归档到已处理列表。
7. 最高权限管理员可以进入“咨询记录”，按日期筛选、分页查看和导出 Dify 智能咨询记录。

权限规则：

- `super_admin`：最高权限，可以管理内容、上传资源、管理管理员账户。
- `admin`：可以管理内容、上传资源、处理问题反馈，不能管理账户，也不能查看 Dify 咨询记录。

## 10. Dify 智能咨询

本项目采用后端代理 Dify API 的方式：

```text
用户网页 -> 本站后端 /api/public/chat -> Dify API
```

好处：

- Dify API Key 不会暴露给浏览器。
- 可以在本站数据库中记录用户问题、Dify 回答、时间和 IP。
- 只有最高权限管理员可以在后台查看和导出咨询记录。

如果暂时不配置 `DIFY_API_KEY`，前台智能咨询会提示服务不可用，但网站其他功能不受影响。

## 11. 数据备份

需要备份：

```text
data/site.db
uploads/
.env
```

`data/site.db` 中包含官网内容、管理员账户、问题反馈、Dify 咨询记录和审计日志。导出的 Excel 只是下载副本，不能替代数据库备份。

推荐每天备份一次：

```bash
mkdir -p /backup/haifeng
cp data/site.db /backup/haifeng/site-$(date +%F).db
tar -czf /backup/haifeng/uploads-$(date +%F).tar.gz uploads
```

恢复时停止服务：

```bash
pm2 stop haifeng-website
cp /backup/haifeng/site-YYYY-MM-DD.db data/site.db
tar -xzf /backup/haifeng/uploads-YYYY-MM-DD.tar.gz
pm2 start haifeng-website
```

## 12. 更新部署

上传新版代码后：

```bash
cd /var/www/haifeng-website
npm install --omit=dev
npm test
pm2 restart haifeng-website
```

如果只是修改前端静态文件或后端代码，重启 PM2 即可。不要删除 `data/`、`uploads/`、`.env`。

## 13. 常见问题

### 访问后台 404

检查 `.env` 中的 `ADMIN_PATH`，后台必须使用这个路径访问。项目默认不会开放 `/admin`。

### 登录失败

确认手机号和密码与首次启动时 `.env` 中的值一致。如果数据库已经生成过超级管理员，后续修改 `.env` 不会重置该账号，需要进入后台用最高权限账号重置。

### 图片上传失败

检查：

```bash
ls -ld uploads
```

确保运行 PM2 的用户对 `uploads/` 有写入权限。Nginx 的 `client_max_body_size` 也要大于上传文件大小。

### 智能咨询不可用

检查 `.env`：

```env
DIFY_API_BASE_URL=https://api.dify.ai/v1
DIFY_API_KEY=你的Dify应用APIKey
```

修改后重启：

```bash
pm2 restart haifeng-website
```

### 问题反馈无法继续提交

同一个 IP 每天最多提交 3 次问题反馈。第二天会自动恢复额度。

### 502 Bad Gateway

检查 Node 服务是否在运行：

```bash
pm2 status
pm2 logs haifeng-website
```

确认 `.env` 中 `PORT=8080`，Nginx `proxy_pass` 也是 `http://127.0.0.1:8080`。

### 换后台路径

修改 `.env`：

```env
ADMIN_PATH=/新的隐藏路径
```

然后：

```bash
pm2 restart haifeng-website
```

使用新路径访问后台。
