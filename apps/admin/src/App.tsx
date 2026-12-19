export default function App() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: '#F5EDE4',
        color: '#30221F',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <section
        style={{
          maxWidth: 480,
          width: '100%',
          padding: 24,
          borderRadius: 12,
          border: '1px solid #C9B6A8',
          background: '#FFFDFA',
        }}
      >
        <h1 style={{ margin: '0 0 8px', color: '#702F3D' }}>Neko Nail Admin</h1>
        <p style={{ margin: 0, lineHeight: 1.6, color: '#66554E' }}>
          Khung ứng dụng quản lý cửa hàng (mobile-first) đã sẵn sàng. Khi triển khai chính thức, hãy gắn xác thực server-side và lưu ảnh bill trong private bucket.
        </p>
      </section>
    </main>
  );
}
