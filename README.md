> **AI 开发声明**
>
> 本项目由 AI 开发。
> - 使用模型：`kimi-code/k3.1-pro`（Kimi，Moonshot AI）。
> - 当前上下文 Token 总数：**323,108**。
> - 统计明细：输入上下文 321,797（缓存读取 303,431 + 其他输入 18,366）+ 当次输出 1,311。
> - 统计时点：2026-12-29 本次 README 更新。
>
> 后续每次修改项目时，同步刷新本声明中的模型信息和当前上下文 Token 总数。

# ElecMES

ElecMES 是面向复杂电子设备生产的制造执行系统，覆盖产品方案、部件、拉线、站点、生产工单、装配追溯、不良维修和密钥管理。后端采用 Python Flask，前端采用 React 与 Ant Design 6，支持简体中文和英文。

## 功能特性

### 产品与工艺

- 整机品类、整机方案、整机实例管理。
- 部件品类、部件方案、部件实例管理。
- 拉线方案、拉线实例、站点方案、站点实例管理。
- 品类自定义技术属性：文本、整数、小数、布尔、日期和单选。
- 部件敏感技术参数加密保存，并按角色控制明文查看权限。
- 整机方案维护 BOM 和允许生产的拉线方案。
- 拉线方案按顺序维护工艺路线。
- 拉线实例按方案生成站点，并支持新增、删除、停用和排序。

### 生产执行

- 工单创建、编辑、下达、取消和完工。
- 下达工单时批量生成整机实例，并保留当时使用的 BOM 与路线。
- SN 规则：`方案编码-YYYYMMDD-4位流水`。
- 部件 SN 支持手工录入和批量生成。
- 整机与部件装配绑定、维修解绑和换件追溯。
- 过站顺序、BOM 齐套、机种线体、工单状态及未闭环不良校验。
- 不通过过站自动生成不良记录，维修闭环后在原站重检。
- 全部整机末站通过后，工单自动完工。
- 生产看板展示工单、整机、不良和当日过站情况。

### 权限与 KMS

- 登录认证和五类预定义角色：管理员、工程师、产线工人、维修员、只读用户。
- 菜单、操作按钮和后端接口均执行角色权限控制。
- AES-256-GCM 加密解密和 Ed25519 签名验签工具。
- 密钥按唯一序号调用，支持创建、启停和公钥查看。
- 过站记录与完工记录自动签名，并可在详情页重新验证。
- 部件敏感参数使用同一 KMS 服务加密保存。

### 界面与部署

- Ant Design 6 浅色设计，提供完整表格、表单、详情和操作反馈。
- 内置简体中文、英文，语言选择自动保存。
- 开发环境使用 SQLite；部署支持 SQLite、MySQL/MariaDB、PostgreSQL。
- 提供 Ubuntu/RHEL 系列安装脚本。
- 使用 Gunicorn、systemd 和 Nginx 运行，支持域名绑定、Let's Encrypt 或已有 SSL 证书。

## 使用手册

- [系统管理员使用手册](docs/admin-guide-zh-CN.pdf)
- [工程师使用手册](docs/engineer-guide-zh-CN.pdf)
- [产线工人使用手册](docs/operator-guide-zh-CN.pdf)
- [API Reference](API_REFERENCE.md)

## 技术栈

| 部分 | 技术 |
| --- | --- |
| 后端 | Python 3.12、Flask、Flask-SQLAlchemy、Flask-Migrate、Flask-Login |
| 前端 | React 19、TypeScript、Vite 8、Ant Design 6、react-i18next |
| 数据库 | SQLite、MySQL/MariaDB、PostgreSQL |
| 密码服务 | cryptography、AES-256-GCM、Ed25519 |
| 生产部署 | Gunicorn、Nginx、systemd、Certbot |

## 开发环境搭建

### 环境要求

- Python 3.12。
- Node.js 24 LTS 和 npm。
- Git Bash、macOS 或 Linux Shell。

### 1. 获取代码并配置

```bash
git clone https://github.com/weilv1988ai/ElecMES
cd ElecMES
cp .env.example .env
```

开发配置示例使用 SQLite，并带有仅供本地开发使用的初始账号和 KMS 示例密钥。部署时由安装脚本生成独立随机密钥。

主要配置项：

| 配置项 | 用途 |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy 数据库连接地址 |
| `SECRET_KEY` | 登录会话签名密钥 |
| `KMS_MASTER_KEY` | Base64 编码的 32 字节 KMS 主密钥 |
| `ADMIN_USERNAME` | 初始管理员账号，默认 `admin` |
| `ADMIN_PASSWORD` | 初始管理员密码 |
| `MES_SIGNING_KEY_SERIAL` | 业务签名默认密钥序号 |
| `MES_ENCRYPTION_KEY_SERIAL` | 敏感参数默认加密密钥序号 |
| `COOKIE_SECURE` | HTTPS 部署时设为 `true` |

### 2. 启动后端

Linux/macOS：

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
flask --app wsgi:app db upgrade
flask --app wsgi:app init-app
flask --app wsgi:app run --host 127.0.0.1 --port 5055
```

Windows Git Bash：

```bash
python -m venv .venv
source .venv/Scripts/activate
pip install -r backend/requirements.txt
cd backend
flask --app wsgi:app db upgrade
flask --app wsgi:app init-app
flask --app wsgi:app run --host 127.0.0.1 --port 5055
```

初始化命令创建数据库表、初始管理员、业务签名密钥和敏感参数加密密钥。重复执行会保留现有用户和密钥。

### 3. 启动前端

另开终端：

```bash
cd frontend
npm ci
npm run dev
```

访问 <http://127.0.0.1:5180>。Vite 会将 `/api` 请求转发到 `127.0.0.1:5055`。

使用 `.env.example` 时，初始账号为 `admin`，密码为 `Admin123!`。

### 4. 构建检查

```bash
cd frontend
npm run build

cd ../backend
python -m compileall app wsgi.py
flask --app wsgi:app db check

cd ..
bash -n deploy/install.sh
```

## 部署方法

### 部署准备

- Ubuntu 或 RHEL、CentOS、Rocky Linux、AlmaLinux、Oracle Linux、Fedora。
- 以 `root` 或 `sudo` 执行安装脚本。
- 使用外部 MySQL/PostgreSQL 时，提前创建数据库并授予连接用户建表和读写权限。
- 启用 SSL 时，域名已解析到服务器，公网 TCP 80/443 可访问。

安装脚本会安装系统依赖和 Node.js LTS，创建 Python 虚拟环境，构建前端，执行数据库迁移，并配置 Gunicorn、systemd 与 Nginx。

### SQLite 部署

```bash
sudo bash deploy/install.sh --domain mes.example.com
```

默认数据库文件位于 `/var/lib/elecmes/elecmes.db`。

### MySQL/MariaDB 部署

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --database-url 'mysql+pymysql://elecmes:password@127.0.0.1/elecmes?charset=utf8mb4'
```

### PostgreSQL 部署

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --database-url 'postgresql+psycopg://elecmes:password@127.0.0.1/elecmes'
```

数据库密码中的 URL 保留字符需要进行百分号编码。

### 使用 Let's Encrypt 证书

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --ssl-email admin@example.com \
  --enable-ssl
```

Certbot 使用 Nginx 插件签发并安装证书，同时配置 HTTP 跳转 HTTPS。证书自动续期由系统 Certbot 定时任务执行。

### 使用已有 SSL 证书

准备 PEM 格式的完整证书链和对应的未加密 PEM 私钥，然后执行：

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --ssl-cert /path/to/fullchain.pem \
  --ssl-key /path/to/privkey.pem
```

`--ssl-cert` 和 `--ssl-key` 必须一起使用，不能与 `--enable-ssl` 同时指定。脚本会校验文件，将证书安装到 `/etc/elecmes/ssl/fullchain.pem`，将私钥安装到 `/etc/elecmes/ssl/private.key`，并配置 HTTPS 和 HTTP 跳转。

证书链文件应包含服务器证书及所需中间证书。更换证书时，使用新的证书和私钥路径重新执行相同命令。Nginx 配置检查通过后才会重启服务。

### 更新与运维

重复执行同一个安装命令即可更新程序。脚本保留现有数据库、登录会话密钥、KMS 主密钥和证书。

```bash
sudo systemctl status elecmes
sudo systemctl status nginx
sudo journalctl -u elecmes -n 100
curl https://mes.example.com/api/v1/health
```

环境文件为 `/etc/elecmes/elecmes.env`，默认安装目录为 `/opt/elecmes`。应备份数据库和 `KMS_MASTER_KEY`；缺少原主密钥将无法解密已有部件敏感参数。

## 项目结构

```text
.
├── backend/
│   ├── app/
│   │   ├── api/             # 认证、基础数据、生产和 KMS 接口
│   │   ├── models/          # 数据库模型
│   │   ├── services/        # 生产事务、SN 和 KMS 服务
│   │   └── __init__.py      # Flask 应用工厂与初始化命令
│   ├── migrations/          # Alembic 数据库迁移
│   ├── requirements.txt
│   └── wsgi.py
├── frontend/
│   ├── src/
│   │   ├── pages/           # 业务页面
│   │   ├── App.tsx          # 路由与 Ant Design 配置
│   │   └── i18n.ts          # 中英文资源
│   ├── package-lock.json
│   └── vite.config.ts
├── deploy/
│   ├── install.sh
│   ├── elecmes.service.template
│   ├── nginx.conf.template
│   └── nginx-ssl.conf.template
├── docs/                    # 角色使用手册 PDF
├── API_REFERENCE.md
└── .env.example
```
