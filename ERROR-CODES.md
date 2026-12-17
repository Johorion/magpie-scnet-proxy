# 错误码

插件对外只抛这几类错误；文案与 README、日志保持同一口径。

| code | 位置 | 含义 | magpie 行为 |
| --- | --- | --- | --- |
| `session_expired` | loader / usage | 网页会话已失效，续期三链全失败 | 标记账号「需要重新登录」 |
| `sign_in_required` | loader | 账号没有可用的 API Key，也没有网页会话 | 请求失败，提示重新登录 |
| `upstream_error` | 上游 | 超算接口 4xx/5xx（非登录问题） | 透传状态码，自动换账号/模型 |
| `not_implemented` | loader | 非 chat completions / models 的端点 | 501，不重试 |

判定规则：

- HTTP 401、业务 `code` 为 `401`、客户端 token 失效码 `1015` → 一律视为登录失效。
- 其余 4xx/5xx 保留上游原文进 `message`。
- 续期成功时把新会话写回账号，不向用户报错。