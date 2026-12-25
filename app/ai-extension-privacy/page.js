export const metadata = {
  title: "HAC+ AI Companion Privacy",
  description: "Privacy policy for the HAC+ AI browser companion extension.",
};

export default function AIExtensionPrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-slate-900 dark:text-slate-100">
      <p className="text-xs font-semibold uppercase tracking-widest text-blue-500">HAC+ AI</p>
      <h1 className="mt-3 text-3xl font-bold">Browser Companion Privacy Policy</h1>
      <p className="mt-2 text-sm text-slate-500">Last updated: December 25, 2026</p>
      <section className="mt-8 space-y-5 text-sm leading-7">
        <p>The HAC+ AI Browser Companion lets you explicitly authorize one browser tab so the HAC+ AI workspace can inspect that page. It is designed to operate only after you initiate authorization.</p>
        <h2 className="text-lg font-semibold">Data the extension accesses</h2>
        <p>When you authorize a tab, the extension reads that tab&apos;s visible page title, URL, text, and a limited list of links. It does not read cookies, passwords, browsing history, or unrelated tabs.</p>
        <h2 className="text-lg font-semibold">How data is used</h2>
        <p>Page content is passed to the HAC+ AI page in your browser so the selected AI model can use it as context. In local-model mode, model inference happens on your device. The extension itself does not upload page content to HAC+ servers or a third-party AI provider.</p>
        <h2 className="text-lg font-semibold">Storage and sharing</h2>
        <p>The extension stores the currently authorized tab ID and origin in Chrome&apos;s session storage so authorization can be checked during that browser session. It does not sell or share browsing content. Closing the authorized tab clears that authorization.</p>
        <h2 className="text-lg font-semibold">Permissions</h2>
        <p><b>activeTab</b> provides temporary access to the tab you explicitly authorize. <b>scripting</b> reads the selected tab&apos;s visible content. <b>storage</b> keeps the temporary authorization state. No broad browsing-history, cookie, or all-sites host permission is requested.</p>
        <h2 className="text-lg font-semibold">Contact</h2>
        <p>For privacy questions, contact the HAC+ team through the contact information published on hacplus.app.</p>
      </section>
    </main>
  );
}
