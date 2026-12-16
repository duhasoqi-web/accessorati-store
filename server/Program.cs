using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.DataProtection;
using System.Text.Json.Nodes;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHttpClient(); builder.Services.AddSingleton<Store>();
// A single instance intentionally invalidates admin sessions on every restart.
builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
builder.Services.AddProblemDetails();
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 6_000_000);
builder.Services.AddAntiforgery(o => { o.HeaderName="X-CSRF-TOKEN"; o.Cookie.HttpOnly=true; o.Cookie.SameSite=SameSiteMode.Strict; o.Cookie.SecurePolicy=builder.Environment.IsDevelopment()?CookieSecurePolicy.SameAsRequest:CookieSecurePolicy.Always; });
builder.Services.AddAuthentication("Admin").AddCookie("Admin", o => {
    o.Cookie.Name="BmcMan.Admin"; o.Cookie.HttpOnly=true; o.Cookie.SameSite=SameSiteMode.Strict;
    o.Cookie.SecurePolicy=builder.Environment.IsDevelopment()?CookieSecurePolicy.SameAsRequest:CookieSecurePolicy.Always;
    o.ExpireTimeSpan=TimeSpan.FromMinutes(30); o.SlidingExpiration=false;
    o.Events.OnRedirectToLogin=c=>{c.Response.StatusCode=401; return Task.CompletedTask;};
    o.Events.OnRedirectToAccessDenied=c=>{c.Response.StatusCode=403; return Task.CompletedTask;};
    o.Events.OnValidatePrincipal=c=>{
        var id=c.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        if(string.IsNullOrWhiteSpace(builder.Configuration["Admin:UserId"]) || id!=builder.Configuration["Admin:UserId"]) c.RejectPrincipal();
        return Task.CompletedTask;
    };
});
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(o=>{
    o.RejectionStatusCode=429;
    o.GlobalLimiter=PartitionedRateLimiter.Create<HttpContext,string>(c=>RateLimitPartition.GetFixedWindowLimiter(c.Connection.RemoteIpAddress?.ToString()??"unknown",_=>new(){PermitLimit=180,Window=TimeSpan.FromMinutes(1),QueueLimit=0}));
    o.AddPolicy("checkout",c=>RateLimitPartition.GetFixedWindowLimiter(c.Connection.RemoteIpAddress?.ToString()??"unknown",_=>new(){PermitLimit=5,Window=TimeSpan.FromMinutes(10),QueueLimit=0}));
});
var app=builder.Build();
var loginGate = new AdminLoginGate();
if (string.Equals(builder.Configuration["RENDER"], "true", StringComparison.OrdinalIgnoreCase))
{
    // Render terminates public HTTPS before forwarding requests to Kestrel.
    app.Use(async (context, next) =>
    {
        context.Request.Scheme = "https";
        await next();
    });
}
app.Use(async(c,next)=>{
    c.Response.Headers["X-Content-Type-Options"]="nosniff"; c.Response.Headers["Referrer-Policy"]="strict-origin-when-cross-origin";
    c.Response.Headers["X-Frame-Options"]="DENY";
    c.Response.Headers["Permissions-Policy"]="camera=(), microphone=(), geolocation=()";
    if (c.Request.Path == "/" || c.Request.Path == "/bmc.html")
        c.Response.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
    else c.Response.Headers["Content-Security-Policy"]="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
    if(!app.Environment.IsDevelopment()) c.Response.Headers["Strict-Transport-Security"]="max-age=31536000";
    if(c.Request.Path.StartsWithSegments("/api")) c.Response.Headers.CacheControl="no-store";
    try { await next(); }
    catch (AntiforgeryValidationException) { c.Response.StatusCode=400; await c.Response.WriteAsJsonAsync(new {error="انتهت صلاحية الطلب. حدّث الصفحة وحاول مجددًا."}); }
    catch(StoreException e) {c.Response.StatusCode=e.Status; await c.Response.WriteAsJsonAsync(new {error=e.Message});}
    catch(Exception e) {app.Logger.LogError("Request failed: {Type}",e.GetType().Name); c.Response.StatusCode=500; await c.Response.WriteAsJsonAsync(new {error="حدث خطأ مؤقت. حاول لاحقًا."});}
});
app.UseRateLimiter(); app.UseAuthentication(); app.UseAuthorization();
app.Use(async(c,next)=>{if(c.Request.Path.StartsWithSegments("/api") && HttpMethods.IsPost(c.Request.Method)||c.Request.Path.StartsWithSegments("/api") && (HttpMethods.IsPut(c.Request.Method)||HttpMethods.IsDelete(c.Request.Method))) await c.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(c); await next();});
app.UseStaticFiles();
app.MapGet("/", (IWebHostEnvironment env) => Results.File(Path.Combine(env.WebRootPath, "bmc.html"), "text/html; charset=utf-8"));
app.MapGet("/api/health",()=>Results.Ok(new {status="ok"}));
app.MapGet("/api/csrf",(HttpContext c,IAntiforgery a)=>Results.Ok(new{token=a.GetAndStoreTokens(c).RequestToken}));
app.MapGet("/api/catalog",async(Store s)=>{
    if(!s.Ready) return Results.Json(Demo.Catalog);
    var products=await s.Send("/rest/v1/products?active=eq.true&order=created_at.desc",HttpMethod.Get);
    var categories=await s.Send("/rest/v1/categories?order=name",HttpMethod.Get);
    var settings=await s.Send("/rest/v1/store_settings?id=eq.1",HttpMethod.Get);
    return Results.Json(new {mode="connected",products,categories,settings=settings?[0]});
});
app.MapPost("/api/orders",async(Store s,Checkout input)=>{
    input.Validate();
    var result=await s.Send("/rest/v1/rpc/place_order",HttpMethod.Post,new {p_key=input.RequestKey,p_name=input.Name.Trim(),p_phone=input.Phone.Trim(),p_address=$"{input.City.Trim()}، {input.Area.Trim()}",p_notes=input.Notes?.Trim()??"",p_items=input.Items.Select(i=>new {product_id=i.ProductId,quantity=i.Quantity,size=i.Size})});
    return Results.Json(result);
}).RequireRateLimiting("checkout");
app.MapPost("/api/admin/login",async(HttpContext c,Store s,Login input,IConfiguration cfg)=>{
    if(string.IsNullOrWhiteSpace(cfg["Admin:UserId"])) throw new StoreException("حساب الإدارة لم يُحدّد بعد.",503);
    if(input.Email?.Length is not > 3 or > 200 || input.Password?.Length is not > 0 or > 200) throw new StoreException("تحقق من بيانات الدخول.",400);
    var result=await s.Send("/auth/v1/token?grant_type=password",HttpMethod.Post,new{email=input.Email,password=input.Password},true);
    var id=result?["user"]?["id"]?.GetValue<string>();
    if(id!=cfg["Admin:UserId"] || result?["user"]?["email_confirmed_at"]==null) throw new StoreException("بيانات الدخول أو صلاحية الحساب غير صحيحة.",401);
    // A Supabase user with MFA enabled must not bypass its second factor.
    var factors=result?["user"]?["factors"]?.AsArray();
    var factor=factors?.FirstOrDefault(f=>f?["status"]?.GetValue<string>()=="verified" && f?["factor_type"]?.GetValue<string>()=="totp");
    if(factor!=null) {
        var token=result!["access_token"]!.GetValue<string>();
        var challenge=await AuthApi.Call(cfg,"/factors/"+factor["id"]!.GetValue<string>()+"/challenge",token,new{});
        var principal=new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim(ClaimTypes.NameIdentifier,id!),new Claim("token",token),new Claim("factor",factor["id"]!.GetValue<string>()),new Claim("challenge",challenge!["id"]!.GetValue<string>()),new Claim("mfa_pending","true")},"Admin"));
        await c.SignInAsync("Admin",principal,new AuthenticationProperties{ExpiresUtc=DateTimeOffset.UtcNow.AddMinutes(3)});
        return Results.Ok(new{mfa=true});
    }
    throw new StoreException("فعّل المصادقة الثنائية لحساب الإدارة قبل الدخول. راجع دليل الإعداد.",403);
}).AddEndpointFilter(loginGate.Filter);
app.MapPost("/api/admin/verify",async(HttpContext c,IConfiguration cfg,MfaCode input)=>{
    if(c.User.FindFirstValue("mfa_pending")!="true") return Results.Unauthorized();
    if(input.Code?.Length!=6 || !input.Code.All(char.IsAsciiDigit)) throw new StoreException("أدخل رمزًا من 6 أرقام.",400);
    await AuthApi.Call(cfg,"/factors/"+c.User.FindFirstValue("factor")+"/verify",c.User.FindFirstValue("token")!,new{challenge_id=c.User.FindFirstValue("challenge"),code=input.Code});
    await AuthApi.SignIn(c,c.User.FindFirstValue(ClaimTypes.NameIdentifier)!); return Results.Ok(new{ok=true});
}).RequireAuthorization().AddEndpointFilter(loginGate.Filter);
app.MapPost("/api/admin/logout",async(HttpContext c)=>{await c.SignOutAsync("Admin"); return Results.Ok();});
var admin=app.MapGroup("/api/admin").RequireAuthorization();
admin.AddEndpointFilter(async(ctx,next)=>ctx.HttpContext.User.HasClaim("mfa_pending","true")?Results.Unauthorized():await next(ctx));
admin.MapGet("/me",async(HttpContext c)=>new{authenticated=true,expiresAt=(await c.AuthenticateAsync("Admin")).Properties?.ExpiresUtc});
admin.MapGet("/orders/history", async (Store s, int? page, string? status) =>
{
    var index = Math.Clamp(page ?? 0, 0, 100000);
    var filter = string.IsNullOrWhiteSpace(status) ? "" : "&status=eq." + Uri.EscapeDataString(status);
    return Results.Json(await s.Send($"/rest/v1/orders?select=*,order_items(*)&order=created_at.desc,id.desc&limit=50&offset={index * 50}{filter}", HttpMethod.Get));
});
admin.MapGet("/data",async(Store s)=>Results.Json(new{products=await s.Send("/rest/v1/products?order=created_at.desc",HttpMethod.Get),categories=await s.Send("/rest/v1/categories?order=name",HttpMethod.Get),orders=await s.Send("/rest/v1/orders?select=*,order_items(*)&order=created_at.desc,id.desc&limit=200",HttpMethod.Get),settings=(await s.Send("/rest/v1/store_settings?id=eq.1",HttpMethod.Get))?[0]}));
admin.MapPost("/products",async(Store s,ProductInput p)=>{p.Validate();return Results.Json(await s.Send("/rest/v1/products",HttpMethod.Post,p));});
admin.MapPut("/products/{id:guid}",async(Store s,Guid id,ProductInput p)=>{p.Validate();return Results.Json(await s.Send("/rest/v1/products?id=eq."+id,HttpMethod.Patch,p));});
admin.MapDelete("/products/{id:guid}",async(Store s,Guid id)=>Results.Json(await s.Send("/rest/v1/products?id=eq."+id,HttpMethod.Patch,new{active=false})));
admin.MapPost("/categories",async(Store s,CategoryInput i)=>{if(string.IsNullOrWhiteSpace(i.Name)||i.Name.Length>60)throw new StoreException("أدخل اسم القسم.",400);return Results.Json(await s.Send("/rest/v1/categories",HttpMethod.Post,i.Payload()));});
admin.MapPut("/categories/{id:guid}",async(Store s,Guid id,CategoryInput i)=>{if(string.IsNullOrWhiteSpace(i.Name)||i.Name.Length>60)throw new StoreException("أدخل اسم القسم.",400);return Results.Json(await s.Send("/rest/v1/categories?id=eq."+id,HttpMethod.Patch,i.Payload()));});
admin.MapDelete("/categories/{id:guid}",async(Store s,Guid id)=>Results.Json(await s.Send("/rest/v1/categories?id=eq."+id,HttpMethod.Delete)));
admin.MapPut("/orders/{id:guid}",async(Store s,Guid id,StatusInput i)=>{if(!new[]{"قيد التجهيز","تم الشحن","تم التسليم","ملغي"}.Contains(i.Status))throw new StoreException("حالة غير صالحة.",400);return Results.Json(await s.Send("/rest/v1/rpc/update_order_status",HttpMethod.Post,new{p_id=id,p_status=i.Status}));});
admin.MapPut("/settings",async(Store s,SettingsInput i)=>{if(i.shipping_fee<0||i.shipping_fee>100000||i.contact_phone.Length>30||i.delivery_note.Length>300 )throw new StoreException("تحقق من قيمة التوصيل وطول رقم التواصل ونص التوصيل.",400);if(!ValidFooter(i.footer))throw new StoreException("تحقق من رابط الصورة أو إنستغرام وطول نص الإعلان والشريط.",400);return Results.Json(await s.Send("/rest/v1/store_settings?id=eq.1",HttpMethod.Patch,i.footer is null ? (object)new {i.shipping_fee,i.accepting_orders,i.contact_phone,i.delivery_note} : i));});
admin.MapPost("/upload",async(HttpContext c,Store s)=>{var form=await c.Request.ReadFormAsync();var file=form.Files.GetFile("file")??throw new StoreException("اختر صورة.",400);return Results.Ok(new{url=await s.Upload(file)});});
app.MapGet("/admin", (IWebHostEnvironment env) => Results.File(Path.Combine(env.WebRootPath, "index.html"), "text/html; charset=utf-8"));
app.Run();

static bool ValidFooter(Dictionary<string,string>? footer)
{
    if (footer is null) return true;
    string[] keys = ["tagline", "ticker", "about", "contact", "delivery", "returns", "privacy", "instagram", "discovery_heading", "support_heading", "collection_label", "categories_label", "about_label", "contact_label", "delivery_label", "returns_label", "privacy_label", "credit", "credit_phone"];
    return footer.All(entry => (keys.Contains(entry.Key) || System.Text.RegularExpressions.Regex.IsMatch(entry.Key, @"^promo_(image|title|tag|description|button|category)_[1-9][0-9]*$")) && entry.Value is { Length: <= 2500 } &&
        ((entry.Key != "instagram" && !entry.Key.StartsWith("promo_image_", StringComparison.Ordinal)) || entry.Value.Length == 0 || InputRules.IsHttps(entry.Value)));
}

record Login(string? Email,string? Password);
record MfaCode(string? Code);
record CategoryInput(string Name, string? ImageUrl)
{
    public object Payload()
    {
        var url = ImageUrl?.Trim();
        if (!string.IsNullOrEmpty(url) && !InputRules.IsHttps(url))
            throw new StoreException("أدخل رابط صورة HTTPS صالحًا.", 400);
        return new { name = Name.Trim(), image_url = string.IsNullOrEmpty(url) ? null : url };
    }
}
static class InputRules
{
    public static bool IsHttps(string value) => value.Length <= 1500 &&
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == "https";
}
record StatusInput(string Status);
record SettingsInput(int shipping_fee,bool accepting_orders,string contact_phone,string delivery_note, Dictionary<string,string>? footer);
record Item(Guid ProductId,int Quantity,string? Size);
record Checkout(Guid RequestKey,string Name,string Phone,string City,string Area,string? Notes,Item[] Items){public void Validate(){if(Phone is not {Length:10} || !Phone.StartsWith("05", StringComparison.Ordinal) || !Phone.All(char.IsAsciiDigit)) throw new StoreException("رقم الهاتف يجب أن يتكون من 10 أرقام ويبدأ بـ 05.",400);if(string.IsNullOrWhiteSpace(City)||City.Length>100||string.IsNullOrWhiteSpace(Area)||Area.Length>250)throw new StoreException("أدخلي المدينة والمنطقة.",400);if(!IsText(Name)||!IsText(City)||!IsText(Area))throw new StoreException("الاسم والمدينة والمنطقة تقبل حروفًا ومسافات فقط.",400);if(RequestKey==Guid.Empty||string.IsNullOrWhiteSpace(Name)||Name.Length>100||Notes?.Length>500||Items==null||Items.Length is <1 or >20||Items.Any(i=>i.ProductId==Guid.Empty||i.Quantity is <1 or >20||i.Size is not null&&!ProductInput.ValidSize(i.Size))||Items.Select(i=>(i.ProductId,i.Size)).Distinct().Count()!=Items.Length)throw new StoreException("تحقق من الاسم والهاتف والعنوان ومحتويات السلة.",400);}
    private static bool IsText(string? value) => !string.IsNullOrWhiteSpace(value) &&
        System.Text.RegularExpressions.Regex.IsMatch(value, @"\A[\p{L}\p{M} ]+\z") && value.Any(char.IsLetter);
}
record ProductInput(string name,Guid category_id,string description,int price,int stock,string image_url,bool active,bool is_demo,int? original_price,Dictionary<string,int>? sizes){
public static bool ValidSize(string value)=>value.Length is >=1 and <=20 && value==value.Trim() && value.All(c=>char.IsLetterOrDigit(c)||c is ' ' or '-' or '.' or '/');
public void Validate(){if(sizes is not null&&(sizes.Count is <1 or >30||sizes.Any(pair=>!ValidSize(pair.Key)||pair.Value is <0 or >100000)||sizes.Sum(pair=>pair.Value)!=stock))throw new StoreException("تحقق من المقاسات وكمياتها.",400);if(original_price is int previousPrice && (previousPrice <= price || previousPrice > 10000000))throw new StoreException("السعر قبل الخصم لازم يكون أعلى من سعر البيع.",400);if(string.IsNullOrWhiteSpace(name)||name.Length>120||description.Length>2000||category_id==Guid.Empty||price is <1 or >10000000||stock is <0 or >100000||!Uri.TryCreate(image_url,UriKind.Absolute,out var u)||u.Scheme!="https"||image_url.Length>1500)throw new StoreException("تحقق من بيانات المنتج والسعر والكمية ورابط الصورة الآمن.",400);}}
static class AuthApi{
 public static async Task SignIn(HttpContext c,string id)=>await c.SignInAsync("Admin",new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim(ClaimTypes.NameIdentifier,id)},"Admin")),new AuthenticationProperties{IsPersistent=false});
 public static async Task<JsonNode?> Call(IConfiguration cfg,string path,string token,object body){using var client=new HttpClient{Timeout=TimeSpan.FromSeconds(20)}; using var request=new HttpRequestMessage(HttpMethod.Post,cfg["Supabase:Url"]!.TrimEnd('/')+"/auth/v1"+path); request.Headers.Add("apikey",cfg["Supabase:ServiceKey"]);request.Headers.Authorization=new("Bearer",token);request.Content=JsonContent.Create(body);using var result=await client.SendAsync(request);if(!result.IsSuccessStatusCode)throw new StoreException("تعذر التحقق من رمز المصادقة.",401);return JsonNode.Parse(await result.Content.ReadAsStringAsync());}
}
