# ElecMES 项目指南

## 项目概述

ElecMES 是面向复杂电子设备生产的制造执行系统。后端使用 Flask，前端使用 React 与 Ant Design 6，支持 SQLite、MySQL/MariaDB、PostgreSQL，提供简体中文和英文界面。

项目包含完整源码、数据库迁移、Linux 部署脚本、API 文档和角色使用手册。`github-release/` 是用于提交 GitHub 的干净发布镜像，不包含运行数据库、依赖目录或缓存。

## 功能清单

### 基础数据与工艺

- 整机品类、整机方案、整机实例管理。
- 部件品类、部件方案、部件实例管理。
- 拉线方案、拉线实例管理。
- 站点方案、站点实例管理。
- 品类动态属性定义：文本、整数、小数、布尔、日期、单选。
- 方案按所属品类定义填写属性，执行必填、类型和选项校验。
- 部件敏感属性使用 KMS 加密保存，仅管理员和工程师可查看明文。
- 整机方案到部件方案的 BOM 关系，包含部件方案和单机用量。
- 拉线方案到站点方案的工艺路线，包含顺序和 BOM 齐套检查开关。
- 整机方案到拉线方案的机种线体授权关系。
- 拉线实例按方案生成站点，之后可新增、删除、启停和排序。

### 生产执行

- 工单创建、编辑、删除、下达、取消和自动完工。
- 下达工单时批量生成整机实例，并保存 BOM 与路线快照。
- SN 格式：`方案编码-YYYYMMDD-4位流水`。
- 部件 SN 支持手工录入和按方案、日期、数量批量生成。
- 整机实例与部件实例装配绑定，记录站点、操作人和绑定时间。
- 维修换件时解绑部件，保留完整装配历史。
- 过站校验工单状态、机种线体、站点归属、路线顺序、BOM 齐套和未闭环不良。
- 不通过过站自动生成不良记录。
- 不良维修、维修记录、换件和闭环；闭环后在原站重新过站。
- 末站通过且不良全部闭环后生成完工记录；全部整机完工后工单自动完工。
- 生产看板统计工单、整机、不良和当日过站情况。
- 整机和部件详情提供完整追溯信息。

### 认证与权限

- 登录、退出、当前用户查询。
- 用户创建、编辑、启停、密码重置和角色分配。
- 预定义角色：`admin`、`engineer`、`operator`、`repair`、`viewer`。
- 菜单、按钮、前端路由和后端 API 均执行角色权限控制。

### KMS

- 密钥创建、列表、启停和公钥查看。
- 按唯一密钥序号执行加密、解密、签名和验签。
- 加密算法为 AES-256-GCM，签名算法为 Ed25519。
- 独立 KMS 工具页仅向管理员开放。
- 过站记录和完工记录自动签名，可重新验证。
- 部件敏感属性通过同一 KMS 服务加解密。
- 密钥操作审计不记录明文、密文、私钥或签名内容。

### 界面与部署

- Ant Design 6 固定浅色主题。
- 内置 `zh-CN` 和 `en-US`，语言选择持久化。
- Ubuntu/RHEL 系列安装脚本。
- Gunicorn、systemd、Nginx 部署。
- 域名绑定、Let's Encrypt 自动证书和已有 PEM 证书部署。

## 技术栈

| 部分 | 技术 |
| --- | --- |
| 语言 | Python 3.12、TypeScript 5.9 |
| 后端 | Flask 3.1、Flask-SQLAlchemy、Flask-Migrate/Alembic、Flask-Login |
| 前端 | React 19、Vite 8、Ant Design 6.7、React Router、react-i18next、Day.js |
| 数据库 | SQLite、MySQL/MariaDB（PyMySQL）、PostgreSQL（psycopg） |
| 密码服务 | cryptography、AES-256-GCM、Ed25519 |
| 生产运行 | Gunicorn、Nginx、systemd、Certbot |

## 目录结构

```text
backend/
  app/
    api/             认证、基础数据、生产、KMS 接口
    models/          SQLAlchemy 模型
    services/        KMS、SN、工单和生产事务
    config.py        环境配置
    extensions.py    Flask 扩展
  migrations/        Alembic 迁移
  wsgi.py            WSGI 入口
frontend/
  src/
    pages/           业务页面
    api.ts           API 客户端
    auth.tsx         登录状态与角色判断
    i18n.ts          中英文资源
    App.tsx          路由和 Ant Design 全局配置
deploy/              安装脚本及 Nginx、systemd 模板
docs/                发布目录中的角色手册 PDF
API_REFERENCE.md     发布目录中的 API 文档
README.md            发布目录中的项目说明
github-release/      GitHub 发布镜像
```

## 开发命令

以下命令默认从项目根目录执行。

### 首次配置

```bash
cp .env.example .env
python -m venv .venv
```

Linux/macOS：

```bash
source .venv/bin/activate
```

Windows Git Bash：

```bash
source .venv/Scripts/activate
```

安装后端依赖：

```bash
pip install -r backend/requirements.txt
```

### 初始化并启动后端

```bash
cd backend
flask --app wsgi:app db upgrade
flask --app wsgi:app init-app
flask --app wsgi:app run --host 127.0.0.1 --port 5055
```

`init-app` 创建初始管理员及默认业务签名、加密密钥。使用 `.env.example` 时，开发账号为 `admin`，密码为 `Admin123!`。

### 启动前端

另开终端：

```bash
cd frontend
npm ci
npm run dev
```

访问 `http://127.0.0.1:5180`。Vite 将 `/api` 转发到 `127.0.0.1:5055`。

### 构建与检查

```bash
cd frontend
npm run build

cd ../backend
python -m compileall app wsgi.py
flask --app wsgi:app db check

cd ..
bash -n deploy/install.sh
```

当前项目没有独立自动化测试套件。除上述检查外，修改业务流程后必须使用真实 API 请求覆盖受影响的成功和失败场景。

### 数据库迁移

修改模型后：

```bash
cd backend
flask --app wsgi:app db migrate -m "Describe the change"
flask --app wsgi:app db upgrade
flask --app wsgi:app db check
```

必须检查自动生成的迁移内容，并将迁移文件纳入提交。

### 部署

Let's Encrypt：

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --ssl-email admin@example.com \
  --enable-ssl
```

已有证书：

```bash
sudo bash deploy/install.sh \
  --domain mes.example.com \
  --ssl-cert /path/to/fullchain.pem \
  --ssl-key /path/to/privkey.pem
```

## 技术规约

### 通用

- 日常交流和项目文档使用中文；代码注释使用英文。
- 遵循现有命名和结构，不为一次性需求增加抽象层或配置项。
- 只修改与任务相关的文件。
- 新增依赖前确认现有依赖无法满足，并在项目虚拟环境或前端项目内安装。
- 不提交 `.env`、数据库文件、私钥、日志、`node_modules`、虚拟环境和缓存。

### 后端

- 使用 Flask 应用工厂；接口挂在 `/api/v1` 下。
- 蓝图注册时显式保留完整 URL 前缀，避免覆盖蓝图已有前缀。
- 使用 `BusinessError` 返回稳定错误码；前端根据错误码翻译系统消息。
- 列表使用统一分页结构：`items`、`total`、`page`、`page_size`。
- 使用 `roles_required` 和 `login_required` 做服务端鉴权，不能仅依赖前端隐藏按钮。
- 业务写入使用事务；工单、SN、绑定、过站和维修必须保留并发控制。
- SN 发号保留唯一索引、行锁及冲突重试，不生成超过每日 `9999` 的序号。
- 使用 SQLAlchemy 跨数据库能力，避免只适用于某一种数据库的字段、约束和 SQL。
- 时间戳默认使用 UTC；SN 日期使用服务器本地日期。
- 迁移必须同时考虑 SQLite batch 模式和 MySQL/PostgreSQL。

### 前端

- UI 使用 Ant Design 6 组件和 `ConfigProvider` design token。
- 固定浅色主题，不增加暗色模式。
- 不引入其他 UI 组件库。
- 新增界面文案时同步维护 `zh-CN`、`en-US`、Ant Design locale 和 Day.js locale。
- 菜单、路由和操作按钮按角色展示；后端权限仍是最终边界。
- API 请求统一经过 `frontend/src/api.ts`，错误统一经过现有错误处理。
- 页面需要包含加载、空数据、校验、删除确认和操作失败反馈。

### KMS 与敏感信息

- 密钥材料只能以包裹后的形式保存，`KMS_MASTER_KEY` 只从环境读取。
- 对称私钥和签名私钥不得通过 API 导出或写入日志。
- 加密密钥只用于加解密，签名密钥只用于签名验签。
- AES-GCM 每次加密必须使用独立随机 nonce。
- 业务签名使用规范化 JSON payload，验签必须重新使用原 payload。
- 审计记录不得保存明文、密文、私钥或签名内容。
- 部署升级必须保留原 `KMS_MASTER_KEY`，否则历史敏感属性无法解密。

### 文档与发布镜像

- 修改路由、权限或请求结构时同步更新 `github-release/API_REFERENCE.md`。
- 修改功能、命令或部署参数时同步更新 `github-release/README.md`。
- 每次修改项目后，刷新 `github-release/README.md` 顶部的 AI 开发声明、模型信息和当前上下文 Token 总数。Token 合计按最新会话用量记录中的输入上下文、缓存输入和当次输出计算，并注明统计口径。
- 修改本文件描述的功能、命令、规约或边界时同步更新两个 `AGENTS.md`。
- 修改源码或部署文件后同步到 `github-release/`，但不得复制数据库、`.env`、依赖目录和缓存。
- 角色手册只使用岗位和日常操作措辞，避免开发框架、数据库、算法等技术性表达。

## 业务与技术边界

### 当前范围

- 当前角色为预定义角色，不包含自定义权限点、组织架构或单点登录。
- 动态属性定义在整机/部件品类上，属性值保存在方案上，不扩展到实例动态属性。
- 整机实例只能通过工单下达生成，不提供独立随意创建入口。
- 已发布方案的属性、BOM、工艺路线和机种线体锁定，变更通过新版本完成。
- 工单下达后使用自己的 BOM 和路线快照；拉线实例后续调整只影响新工单。
- 拉线实例有生产引用的站点不能物理删除，可保留或停用。
- 过站不能跳站、重复推进或跨线；维修闭环后必须回原站重检。
- 有生产或装配历史的数据优先保留历史，不提供破坏追溯关系的删除方式。
- KMS 是应用内软件密钥库，不包含 HSM、密钥明文导入导出、轮换或密钥删除。
- 用户录入的品类、方案等名称不自动翻译。
- 当前不包含库存、采购、排产优化、设备采集、条码打印或独立质检模块。

### 部署边界

- 开发生产服务为 Flask 和 Vite；生产使用 Gunicorn 与 Nginx。
- Gunicorn 仅监听本地地址，外部流量通过 Nginx。
- `--ssl-cert` 与 `--ssl-key` 必须一起提供，且不能与 `--enable-ssl` 同时使用。
- 已有证书使用 PEM 完整证书链和未加密 PEM 私钥。
- Let's Encrypt 需要域名解析及公网 80/443 可达。
- 当前 Windows 环境不能替代 Ubuntu/RHEL 上 systemd、SELinux、Nginx 和证书签发的实际验收。

## 完成标准

- 修改内容完成相应的构建、语法、迁移和真实 API 流程验证。
- 新增或变化的角色权限同时验证允许和拒绝场景。
- 生产流程变更验证成功路径以及顺序、BOM、状态和不良拦截。
- KMS 变更验证正确操作、错误密钥、篡改内容和停用状态。
- 文档与代码行为一致，`AGENTS.md` 和 `github-release/AGENTS.md` 保持一致。
- 发布镜像不包含运行数据、真实密钥或临时文件。
