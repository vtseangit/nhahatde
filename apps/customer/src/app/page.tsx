import { PROJECT_NAME } from "@nha-hat-de/shared";

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-amber-50 px-6 text-stone-900">
      <section className="w-full max-w-2xl rounded-3xl border border-amber-200 bg-white p-10 shadow-sm sm:p-14">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-amber-800">Customer app</p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">{PROJECT_NAME}</h1>
        <p className="mt-5 max-w-xl text-lg leading-8 text-stone-600">
          Ứng dụng khách hàng đã sẵn sàng để phát triển.
        </p>
      </section>
    </main>
  );
}
