# ElecMES API Reference

版本：`v1`

所有业务接口的基础路径为 `/api/v1`，请求和响应使用 JSON。除健康检查和登录外，接口均要求有效的登录会话 Cookie。

## 通用约定

### 认证

登录成功后，浏览器通过 `HttpOnly` 会话 Cookie 保持登录状态。跨站点脚本调用需要自行处理会话和同源策略。

### 分页

列表接口支持：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `page` | integer | `1` | 页码，从 1 开始 |
| `page_size` | integer | `20` | 每页数量，最大 200 |
| `search` | string | - | 编码、名称或 SN 模糊搜索，视资源而定 |

分页响应：

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "page_size": 20
}
```

### 错误响应

```json
{
  "error": {
    "code": "STATION_SEQUENCE_MISMATCH",
    "message": "Station is not the next required station",
    "details": {}
  }
}
```

常见 HTTP 状态码：

| 状态码 | 含义 |
| --- | --- |
| `200` | 查询、更新或操作成功 |
| `201` | 创建成功 |
| `400` | 请求 JSON 无效 |
| `401` | 未登录或登录信息错误 |
| `403` | 当前角色无权操作 |
| `404` | 资源不存在 |
| `409` | 状态、唯一约束或关联冲突 |
| `422` | 字段、业务规则或密码操作校验失败 |
| `413` | 请求体超过 2 MiB |

### 角色名称

| 值 | 含义 |
| --- | --- |
| `admin` | 系统管理员 |
| `engineer` | 工艺工程师 |
| `operator` | 产线工人 |
| `repair` | 维修员 |
| `viewer` | 只读用户 |

文档中的“已登录用户”包括以上所有角色。

## 健康检查

### `GET /health`

无需认证。

```json
{
  "status": "ok"
}
```

## 认证与用户

### `POST /auth/login`

无需认证。

请求：

```json
{
  "username": "admin",
  "password": "Admin123!"
}
```

响应：

```json
{
  "user": {
    "id": 1,
    "username": "admin",
    "display_name": "System Administrator",
    "role": "admin",
    "active": true,
    "created_at": "2026-12-28T06:26:25.170483"
  }
}
```

错误：`401 INVALID_CREDENTIALS`。

### `POST /auth/logout`

权限：已登录用户。请求体为 `{}`。

### `GET /auth/me`

权限：已登录用户。返回当前用户。

### `GET /auth/users`

权限：`admin`。支持分页。

### `POST /auth/users`

权限：`admin`。

```json
{
  "username": "operator01",
  "display_name": "Line Operator 01",
  "password": "Password1",
  "role": "operator",
  "active": true
}
```

密码至少 8 个字符。角色必须为预定义角色之一。成功返回 `201`。

### `PATCH /auth/users/:id`

权限：`admin`。可修改 `display_name`、`role`、`active`、`password`。管理员不能停用当前登录的自己的账号。

## 品类与动态属性

`kind` 可取 `assembly` 或 `component`。

### 属性定义结构

```json
{
  "id": 1,
  "code": "voltage",
  "name": "Rated Voltage",
  "data_type": "integer",
  "unit": "V",
  "required": true,
  "sensitive": false,
  "sort_order": 1,
  "options": []
}
```

`data_type` 支持 `text`、`integer`、`decimal`、`boolean`、`date`、`select`。`select` 类型必须在 `options` 中提供选项。`sensitive` 仅用于部件品类，敏感值由服务端 KMS 加密。

### `GET /categories/:kind`

权限：已登录用户。支持 `search`、`enabled` 和分页。返回品类及其属性定义。

### `POST /categories/:kind`

权限：`admin`、`engineer`。

```json
{
  "code": "PCBA",
  "name": "Control Board",
  "description": "Controller boards",
  "enabled": true,
  "attributes": [
    {
      "code": "voltage",
      "name": "Rated Voltage",
      "data_type": "integer",
      "unit": "V",
      "required": true,
      "sensitive": false,
      "sort_order": 1,
      "options": []
    }
  ]
}
```

成功返回 `201`。

### `GET /categories/:kind/:id`

权限：已登录用户。

### `PATCH /categories/:kind/:id`

权限：`admin`、`engineer`。可修改品类字段并整体维护 `attributes`。已被方案使用的属性不能删除，也不能修改编码或数据类型。

### `DELETE /categories/:kind/:id`

权限：`admin`、`engineer`。已有方案的品类返回 `409 CATEGORY_IN_USE`。

## 整机与部件方案

### 方案结构

```json
{
  "category_id": 1,
  "code": "GW",
  "version": "V1",
  "name": "Industrial Gateway",
  "description": "",
  "status": "draft",
  "attributes": {
    "region": "CN"
  },
  "bom": [
    {
      "component_scheme_id": 2,
      "quantity": 1,
      "remark": "Main controller"
    }
  ],
  "line_scheme_ids": [1]
}
```

状态：`draft`、`published`、`archived`。部件方案不使用 `bom` 和 `line_scheme_ids`。

发布整机方案要求：

- 必填技术属性完整。
- 至少一条 BOM。
- 至少一条允许的拉线方案。
- BOM 部件方案及拉线方案均已发布。

已发布或归档方案不能修改技术属性、BOM 和机种线体，需要创建新版本。

### `GET /schemes/:kind`

权限：已登录用户。支持 `search`、`category_id`、`status` 和分页。`admin`、`engineer` 可读取敏感属性明文，其他角色收到 `******`。

### `POST /schemes/:kind`

权限：`admin`、`engineer`。成功返回 `201`。

### `GET /schemes/:kind/:id`

权限：已登录用户。返回方案、属性；整机方案同时返回 BOM 和 `line_scheme_ids`。

### `PATCH /schemes/:kind/:id`

权限：`admin`、`engineer`。可修改基础字段、发布或归档方案；草稿方案可修改属性、BOM 和机种线体。

### `DELETE /schemes/:kind/:id`

权限：`admin`、`engineer`。已有实例、工单或 BOM 引用时返回 `409 SCHEME_IN_USE`。

## 站点方案

### `GET /station-schemes`

权限：已登录用户。支持搜索和分页。

### `POST /station-schemes`

权限：`admin`、`engineer`。

```json
{
  "code": "ASM",
  "name": "Assembly",
  "description": "Component assembly",
  "require_bom": true,
  "enabled": true
}
```

`require_bom=true` 时，过站前必须完成工单 BOM 齐套。

### `PATCH /station-schemes/:id`

权限：`admin`、`engineer`。可修改上述字段。

### `DELETE /station-schemes/:id`

权限：`admin`、`engineer`。已有路线或站点实例引用时返回 `409 STATION_IN_USE`。

## 拉线方案与工艺路线

### `GET /line-schemes`

权限：已登录用户。支持 `search`、`status` 和分页。响应包含按顺序排列的 `route`。

### `POST /line-schemes`

权限：`admin`、`engineer`。

```json
{
  "code": "L1",
  "version": "V1",
  "name": "Line One",
  "description": "",
  "status": "published",
  "route": [
    { "station_scheme_id": 1 },
    { "station_scheme_id": 2 }
  ]
}
```

数组顺序即工艺顺序，服务端从 1 重新编号。同一路线中站点方案不能重复。发布时至少需要一个站点。

### `GET /line-schemes/:id`

权限：已登录用户。

### `PATCH /line-schemes/:id`

权限：`admin`、`engineer`。仅草稿方案可修改路线，可发布或归档。

### `DELETE /line-schemes/:id`

权限：`admin`、`engineer`。已有实例或机种线体引用时返回 `409 LINE_IN_USE`。

## 拉线实例与站点实例

### `GET /line-instances`

权限：已登录用户。支持 `search`、`line_scheme_id` 和分页，响应包含站点列表。

### `POST /line-instances`

权限：`admin`、`engineer`。

```json
{
  "line_scheme_id": 1,
  "code": "LINE-A",
  "name": "Production Line A",
  "status": "active"
}
```

拉线方案必须已发布且有路线。服务端按路线自动生成站点实例。

### `GET /line-instances/:id`

权限：已登录用户。

### `PATCH /line-instances/:id`

权限：`admin`、`engineer`。可修改 `code`、`name`、`status`。

### `DELETE /line-instances/:id`

权限：`admin`、`engineer`。已有工单时返回 `409 LINE_IN_USE`。

### `PUT /line-instances/:id/stations`

权限：`admin`、`engineer`。整体保存站点新增、删除、排序和启停。

```json
{
  "stations": [
    {
      "id": 10,
      "station_scheme_id": 2,
      "code": "LINE-A-TEST",
      "name": "Final Test",
      "enabled": true
    },
    {
      "station_scheme_id": 3,
      "code": "LINE-A-PACK",
      "name": "Packing",
      "enabled": true
    }
  ]
}
```

数组顺序即站点顺序。已有过站或工单路线引用的站点不能删除。工单下达后使用自己的路线记录，后续调整应用于新工单。

### `GET /station-instances`

权限：已登录用户。支持 `search`、`line_instance_id` 和分页。

### `PATCH /station-instances/:id`

权限：`admin`、`engineer`。可修改 `code`、`name`、`enabled`。

### `DELETE /station-instances/:id`

权限：`admin`、`engineer`。有生产引用的站点不能删除。

## 部件实例与 SN

### SN 规则

```text
方案编码-YYYYMMDD-4位流水
```

示例：`CTRL-20261228-0001`。每个方案每天独立发号，范围为 `0001` 至 `9999`。

### `GET /component-instances`

权限：已登录用户。支持 `search`、`status`、`component_scheme_id` 和分页。状态包括 `available`、`hold`、`bound`。

### `POST /component-instances`

权限：`admin`、`operator`。手工创建一个部件。

```json
{
  "component_scheme_id": 2,
  "sn": "CTRL-20261228-0010"
}
```

部件方案必须已发布，SN 必须符合规则且唯一。手工序号会推进对应日期的发号位置，避免后续自动 SN 冲突。

### `POST /component-instances/batch`

权限：`admin`、`operator`。

```json
{
  "component_scheme_id": 2,
  "quantity": 10,
  "date": "2026-12-28"
}
```

`date` 可省略，默认服务器当天。成功返回 `201` 和 `items`、`count`。

### `GET /component-instances/:id`

权限：已登录用户。包含当前和历史装配绑定。

### `PATCH /component-instances/:id`

权限：`admin`、`operator`。可将状态改为 `available` 或 `hold`。

### `DELETE /component-instances/:id`

权限：`admin`、`operator`。有装配历史时返回 `409 COMPONENT_IN_USE`。

## 工单

### 状态

`draft` → `released` → `in_progress` → `completed`。满足条件时可转为 `cancelled`。

### `GET /work-orders`

权限：已登录用户。支持 `search`、`status` 和分页。

### `POST /work-orders`

权限：`admin`、`engineer`。

```json
{
  "code": "WO-001",
  "assembly_scheme_id": 1,
  "line_instance_id": 1,
  "planned_quantity": 2,
  "planned_date": "2026-12-28"
}
```

成功返回 `201`，初始状态为 `draft`。

### `GET /work-orders/:id`

权限：已登录用户。返回工单、BOM 记录、路线记录和整机列表。

### `PATCH /work-orders/:id`

权限：`admin`、`engineer`。草稿可修改工单字段。`draft` 或 `released` 且没有过站记录时可取消：

```json
{
  "status": "cancelled"
}
```

### `DELETE /work-orders/:id`

权限：`admin`、`engineer`。仅草稿工单可删除。

### `POST /work-orders/:id/release`

权限：`admin`、`operator`。请求体为 `{}`。

下达时校验：

- 整机方案已发布。
- 拉线实例处于活动状态。
- 整机方案允许使用该拉线方案。
- BOM 完整且拉线至少有一个启用站点。

成功后保存 BOM 与路线，批量生成整机 SN，状态变为 `released`。发号冲突会进行事务重试。

## 整机实例与装配绑定

### `GET /assembly-instances`

权限：已登录用户。支持 `search`、`status`、`work_order_id` 和分页。状态包括 `pending`、`in_progress`、`defect`、`completed`。

### `GET /assembly-instances/:id`

权限：已登录用户。返回装配绑定、过站、不良和完工记录。

### `POST /assembly-instances/:id/bindings`

权限：`admin`、`operator`、`repair`。

```json
{
  "component_sn": "CTRL-20261228-0001",
  "station_instance_id": 10
}
```

校验当前整机站点、部件可用状态、BOM 部件方案和数量。一个部件同一时间只能绑定一台整机。

### `POST /bindings/:id/unbind`

权限：`admin`、`repair`。请求体为 `{}`。整机必须存在未闭环不良，绑定历史会保留。

## 生产过站

### `POST /production/pass`

权限：`admin`、`operator`。

通过：

```json
{
  "assembly_sn": "GW-20261228-0001",
  "station_instance_id": 10,
  "result": "pass",
  "remark": "Normal"
}
```

不通过：

```json
{
  "assembly_sn": "GW-20261228-0001",
  "station_instance_id": 10,
  "result": "fail",
  "remark": "Power-on failed",
  "defect_type": "Function",
  "phenomenon": "No power"
}
```

校验工单状态、机种线体、站点归属、路线顺序、BOM 齐套和未闭环不良。不通过时自动生成不良；维修闭环后在原站重新过站。末站通过后生成整机完工记录。

每条过站记录包含 `payload`、`signature`、`key_serial`、`algorithm`。

### `GET /station-records`

权限：已登录用户。支持 `assembly_sn` 和分页。

## 不良与维修

### `GET /defects`

权限：已登录用户。支持 `search`、`status` 和分页。状态为 `open`、`closed`。

### `GET /defects/:id`

权限：已登录用户。包含维修记录。

### `POST /defects/:id/repairs`

权限：`admin`、`repair`。

```json
{
  "reason": "Damaged control board",
  "action": "Replaced control board",
  "close": true
}
```

`close=true` 时闭环不良并允许整机重新过站；`false` 时只追加维修记录。

## 记录签名验证

### `POST /records/:kind/:id/verify`

权限：已登录用户。`kind` 为 `station` 或 `completion`，请求体为 `{}`。

```json
{
  "valid": true,
  "key_serial": "MES-SIGN-001",
  "algorithm": "Ed25519"
}
```

## 生产看板

### `GET /dashboard`

权限：已登录用户。返回按状态统计的工单、整机、未闭环不良和当日过站数量。

## KMS

所有 KMS 工具接口仅允许 `admin`。业务过站签名、完工签名和敏感参数加解密由服务端内部调用，不要求操作员拥有 KMS 工具权限。

### 密钥结构

```json
{
  "id": 1,
  "serial": "MES-ENC-001",
  "name": "MES sensitive attributes",
  "purpose": "encryption",
  "algorithm": "AES-256-GCM",
  "enabled": true,
  "created_at": "2026-12-28T06:26:25.170483"
}
```

签名密钥额外返回 Base64 `public_key`。私钥和对称密钥不会通过 API 返回。

### `GET /kms/keys`

权限：`admin`。支持 `purpose=encryption|signing` 和分页。

### `POST /kms/keys`

权限：`admin`。

```json
{
  "serial": "CUSTOM-ENC-001",
  "name": "Custom Encryption Key",
  "purpose": "encryption"
}
```

`serial` 可省略，由系统生成。`purpose` 决定算法：`encryption` 使用 AES-256-GCM，`signing` 使用 Ed25519。成功返回 `201`。

### `PATCH /kms/keys/:id`

权限：`admin`。可修改 `name`、`enabled`。密钥序号、用途和算法不可修改。

### Base64 约定

KMS 工具接口的 `data`、`nonce`、`ciphertext`、`plaintext` 和 `signature` 使用 Base64。UTF-8 文本需要先编码为字节，再进行 Base64 编码。

### `POST /kms/encrypt`

```json
{
  "key_serial": "MES-ENC-001",
  "data": "aGVsbG8="
}
```

响应：

```json
{
  "key_serial": "MES-ENC-001",
  "algorithm": "AES-256-GCM",
  "nonce": "Base64 nonce",
  "ciphertext": "Base64 ciphertext with authentication tag"
}
```

每次加密使用独立随机 nonce。

### `POST /kms/decrypt`

```json
{
  "key_serial": "MES-ENC-001",
  "nonce": "Base64 nonce",
  "ciphertext": "Base64 ciphertext"
}
```

响应包含 Base64 `plaintext` 和 UTF-8 解码后的 `text`。认证失败返回 `422 DECRYPTION_FAILED`。

### `POST /kms/sign`

```json
{
  "key_serial": "MES-SIGN-001",
  "data": "aGVsbG8="
}
```

响应包含 `key_serial`、`algorithm`、`signature`。

### `POST /kms/verify`

```json
{
  "key_serial": "MES-SIGN-001",
  "data": "aGVsbG8=",
  "signature": "Base64 signature"
}
```

响应中的 `valid` 为布尔值。签名不匹配返回 `200` 和 `valid=false`；密钥不可用或用途错误返回 `422`。

## 主要业务错误码

| 错误码 | 含义 |
| --- | --- |
| `UNAUTHORIZED` | 未登录 |
| `FORBIDDEN` | 角色权限不足 |
| `DATA_CONFLICT` | 数据唯一性或关联冲突 |
| `PUBLISHED_SCHEME_LOCKED` | 已发布方案结构锁定 |
| `ATTRIBUTE_REQUIRED` | 必填属性缺失 |
| `INVALID_ATTRIBUTE_VALUE` | 属性值格式错误 |
| `KEY_UNAVAILABLE` | 密钥不存在或停用 |
| `KEY_PURPOSE_MISMATCH` | 密钥用途错误 |
| `DECRYPTION_FAILED` | 密文认证失败 |
| `INVALID_SN` | SN 格式错误 |
| `DUPLICATE_SN` | SN 已存在 |
| `SN_EXHAUSTED` | 当日序号耗尽 |
| `LINE_NOT_ALLOWED` | 机种线体不匹配 |
| `INVALID_WORK_ORDER_STATE` | 工单状态不允许操作 |
| `STATION_SEQUENCE_MISMATCH` | 过站顺序错误 |
| `STATION_LINE_MISMATCH` | 站点不属于当前拉线 |
| `BOM_INCOMPLETE` | BOM 未齐套 |
| `OPEN_DEFECT` | 存在未闭环不良 |
| `COMPONENT_UNAVAILABLE` | 部件不可用或已绑定 |
| `COMPONENT_NOT_IN_BOM` | 部件方案不属于 BOM |
| `BOM_QUANTITY_EXCEEDED` | 部件绑定数量超出 BOM |
| `DEFECT_DETAILS_REQUIRED` | 不通过时缺少不良信息 |
| `DEFECT_CLOSED` | 不良已闭环 |
