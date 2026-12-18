import { AskForm } from "../components/ask-form";
import { LogoMark } from "../components/icons";
import { sources } from "../lib/sources";

export default function Home() {
  const schemes = sources.filter((source) => source.category === "scheme" && source.enabled);

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <div className="brand">
            <span className="brand-mark"><LogoMark /></span>
            <span className="brand-name">Groww MF FAQ</span>
          </div>
          <span className="status-badge" role="status">
            <span className="status-dot" aria-hidden="true" />
            Facts-only • No investment advice
          </span>
        </div>
      </header>

      <main className="main-content">
        <section className="hero" aria-labelledby="hero-title">
          <h1 id="hero-title">Mutual Fund FAQ Assistant</h1>
          <p>Welcome. Look up scheme facts from official public pages.</p>
          <p className="facts-note">Facts-only. No investment advice.</p>
        </section>

        <AskForm schemes={schemes} />
      </main>

      <footer className="site-footer">
        <p>
          This assistant provides factual information from official public sources only. It does not provide
          investment advice, recommendations, or performance comparisons.
        </p>
      </footer>
    </div>
  );
}
