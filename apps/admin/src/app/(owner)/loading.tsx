export default function OwnerPageLoading() {
    return (
        <section className="route-loading" role="status" aria-live="polite">
            <span>Đang mở nội dung…</span>
            <div className="route-loading__line route-loading__line--wide" />
            <div className="route-loading__line" />
            <div className="route-loading__panel" />
        </section>
    );
}
