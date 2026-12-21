using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace DfoServer.Network.Management;

internal static partial class GmWebServer
{
    internal sealed record SessionLoginBody(string? Token);

    // 登录页使用：远端提交令牌，常量时间校验成功后种下与 ?k= 相同的 HttpOnly 同站 Cookie。
    // 普通写接口仍要求 X-GM-Request: 1 与同源 Origin（由请求边界统一检查）。
    static void MapSession(WebApplication app, string? gmToken)
    {
        app.MapPost("/api/session", (HttpContext http, SessionLoginBody body) =>
        {
            if (string.IsNullOrEmpty(gmToken))
                return Results.Json(new { ok = false, error = "服务端未配置 GM 令牌" }, statusCode: StatusCodes.Status403Forbidden);
            string presented = body.Token ?? "";
            if (presented.Length is < 1 or > 128 || !TokenMatches(gmToken, presented))
                return Results.Json(new { ok = false, error = "令牌不正确" }, statusCode: StatusCodes.Status403Forbidden);
            http.Response.Cookies.Append("gm_token", gmToken, new CookieOptions
            {
                HttpOnly = true,
                SameSite = SameSiteMode.Strict,
                Path = "/"
            });
            return Results.Json(new { ok = true });
        });
    }
}
