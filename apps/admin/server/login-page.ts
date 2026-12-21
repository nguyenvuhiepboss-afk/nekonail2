const messages: Record<string, string> = {
  VALIDATION: 'Kiểm tra tên đăng nhập và mật khẩu rồi thử lại.',
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu không đúng.',
  LOGIN_THROTTLED: 'Quá nhiều lần đăng nhập. Vui lòng đợi 15 phút rồi thử lại.',
  TOO_LARGE: 'Thông tin đăng nhập quá dài. Vui lòng kiểm tra rồi thử lại.',
  UNAVAILABLE: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.',
};

export function loginPage(
  status = 200,
  code = '',
  headers?: HeadersInit,
  passwordChanged = false,
  fields: Readonly<Record<string, string>> = {},
) {
  const resultHeaders = new Headers(headers);
  resultHeaders.set('Content-Type', 'text/html; charset=utf-8');
  const message = Object.hasOwn(messages, code) ? messages[code] : '';
  const sharedCredentialsError = code === 'INVALID_CREDENTIALS';
  const invalidUsername = code === 'VALIDATION' && Object.hasOwn(fields, 'username');
  const invalidPassword = code === 'VALIDATION' && Object.hasOwn(fields, 'password');
  const showNotice = message && !invalidUsername && !invalidPassword;

  function fieldAttributes(field: 'username' | 'password', invalid: boolean) {
    if (invalid) return ` aria-invalid="true" aria-describedby="${field}-error"`;
    return sharedCredentialsError ? ' aria-describedby="login-error"' : '';
  }

  return new Response(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Đăng nhập · Neko Nail</title>
  <link rel="manifest" href="/manifest.webmanifest?v=neko-cat-v1">
  <link rel="icon" type="image/png" sizes="16x16" href="/admin-icons/neko-cat-v1-16.png">
  <link rel="icon" type="image/png" sizes="32x32" href="/admin-icons/neko-cat-v1-32.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/admin-icons/neko-cat-v1-180.png">
  <link rel="stylesheet" href="/login.css">
</head>
<body>
  <main>
    <div class="brand">
      <img src="/admin-icons/neko-wordmark.png" width="520" height="100" alt="Neko Nail">
      <small>QUẢN LÝ CỬA HÀNG</small>
    </div>
    <h1>Đăng nhập</h1>
    ${showNotice ? `<p class="notice error" id="login-error" role="alert">${message}</p>` : ''}
    ${passwordChanged ? '<p class="notice" role="status">Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.</p>' : ''}
    <form action="/login" method="post">
      <div class="field">
        <label for="username">Tên đăng nhập</label>
        <input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="64" required${fieldAttributes('username', invalidUsername)}>
        ${invalidUsername ? '<p class="field-error" id="username-error" role="alert"><strong>Lỗi:</strong> Nhập tên đăng nhập từ 3 đến 64 ký tự, bắt đầu bằng chữ hoặc số. Có thể dùng dấu chấm, gạch dưới và gạch nối.</p>' : ''}
      </div>
      <div class="field">
        <label for="password">Mật khẩu</label>
        <input type="password" id="password" name="password" autocomplete="current-password" maxlength="256" required${fieldAttributes('password', invalidPassword)}>
        ${invalidPassword ? '<p class="field-error" id="password-error" role="alert"><strong>Lỗi:</strong> Kiểm tra độ dài và ký tự của mật khẩu.</p>' : ''}
      </div>
      <button type="submit">Đăng nhập</button>
    </form>
  </main>
</body>
</html>`, { status, headers: resultHeaders });
}
