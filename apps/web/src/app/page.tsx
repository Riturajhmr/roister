export default function HomePage() {
  return (
    <main className="min-h-screen px-6 py-8 sm:px-10 lg:px-16">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-6xl flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 pb-6">
          <a className="text-xl font-bold tracking-tight" href="#home" aria-label="Roister home">roister</a>
          <span className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">Project foundation</span>
        </header>
        <section id="home" className="grid flex-1 items-center gap-12 py-16 md:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="mb-5 text-sm font-semibold uppercase tracking-[0.18em] text-blue-700">B2B lead operations</p>
            <h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-6xl">Roister Lead List Qualification</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">A workspace for preparing lead lists, applying your Ideal Customer Profile, and understanding qualification results.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <span className="rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white">Campaign workspace coming next</span>
              <a className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50" href="/api/health">View health check</a>
            </div>
          </div>
          <aside className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
            <p className="text-sm font-semibold text-slate-500">FOUNDATION STATUS</p>
            <h2 className="mt-3 text-2xl font-semibold">Ready for the next phase</h2>
            <p className="mt-3 leading-7 text-slate-600">The web app, worker shell, shared packages, and service configuration are in place. Campaign processing will be added in later phases.</p>
            <div className="mt-7 space-y-3 border-t border-slate-100 pt-5 text-sm">
              <p className="flex justify-between gap-4"><span className="text-slate-500">Web application</span><span className="font-medium text-emerald-700">Initialized</span></p>
              <p className="flex justify-between gap-4"><span className="text-slate-500">Background worker</span><span className="font-medium text-emerald-700">Initialized</span></p>
              <p className="flex justify-between gap-4"><span className="text-slate-500">Database and LLM</span><span className="font-medium text-slate-600">Not connected</span></p>
            </div>
          </aside>
        </section>
        <footer className="border-t border-slate-200 py-5 text-sm text-slate-500">Roister Lead List Qualification · Project foundation</footer>
      </div>
    </main>
  );
}
