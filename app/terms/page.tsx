import type { Metadata } from 'next';
import { legalStatus } from '../../src/server/live-agreement.ts';
import { liveAgreementVersion } from '../../src/shared/legal.ts';
import { dataAttribution } from '../../src/shared/contract.ts';

export const metadata: Metadata = { title: 'Terms of Use | FOXY AUTOPSY' };
export const dynamic = 'force-dynamic';

export default function TermsPage() {
  const legal = legalStatus();
  return (
    <article className="panel compliance-document" aria-labelledby="terms-heading">
      <h1 id="terms-heading">FOXY AUTOPSY Terms of Use</h1>
      {legal.adopted
        ? <p>Version {liveAgreementVersion} · Effective {legal.operator.effectiveDate} · Operated by {legal.operator.name}</p>
        : <p>Foxy is the public-facing brand of FOXY AUTOPSY, a free blockchain research tool. Proposed version {liveAgreementVersion}. The operator has yet to adopt these terms. Live investigations are closed.</p>}

      <section aria-labelledby="terms-agreement">
        <h2 id="terms-agreement">Agreement and scope</h2>
        <p>These terms govern your use of FOXY AUTOPSY, including its live Solana investigations and lifecycle charts. To use those live features, affirmatively accept the current version. Review the <a href="/privacy">Privacy Policy</a> for data handling. The homepage, legal pages and synthetic demonstrations are available without registration or agreement acceptance.</p>
      </section>
      <section aria-labelledby="terms-provider">
        <h2 id="terms-provider">CoinGecko and other sources</h2>
        <p>The CoinGecko API, its documentation, data and branding are the property of CoinGecko or its applicable licensors. <a href={dataAttribution.href}>{dataAttribution.label}</a>. Market and on-chain data displayed through this application does not grant users API access, API credentials, a data feed or redistribution rights. FOXY also uses publicly available Solana transaction data to corroborate selected findings.</p>
        <p>Comply with the applicable use restrictions in the <a href="https://www.coingecko.com/en/api_terms">CoinGecko API Terms of Service</a> and with applicable law. Your use of FOXY grants no rights beyond those permitted by these terms and the applicable source terms.</p>
      </section>
      <section aria-labelledby="terms-acceptable">
        <h2 id="terms-acceptable">Acceptable use and data restrictions</h2>
        <p>Use FOXY for lawful interactive research. Do not scrape or bulk extract data, resell, republish, syndicate or redistribute CoinGecko data or API access, create an unrestricted lookup service or feed, or share credentials. Do not evade admission or quota controls, interfere with the service, misrepresent attribution or endorsement, or use findings to harass, discriminate against or unlawfully identify anyone. The operator may throttle, suspend or restrict access to maintain security, capacity and provider compliance.</p>
      </section>
      <section aria-labelledby="terms-risk">
        <h2 id="terms-risk">Evidence, market risk and liability</h2>
        <p>Reports are informational. They are not investment, trading, financial or legal advice. Crypto markets are volatile and losses may be substantial. Evidence is limited to the displayed pool, time window, sample and sources. An unavailable result is not evidence that an event did not occur. Provider descriptions, indexed events, observed wallet relationships and calculated flows do not establish real-world identity, intent, causation or future behavior. Independently verify cited evidence. Synthetic demonstrations use invented data.</p>
        <p>The FOXY operator assumes full responsibility and liability for offering CoinGecko API data through FOXY and is solely responsible for FOXY’s disclosures, disclaimers and warnings about that data. To the fullest extent permitted by applicable law, CoinGecko has no liability for use of its API or data through FOXY and bears no responsibility or liability for users’ financial decisions or outcomes based on FOXY or the CoinGecko API. Mandatory consumer rights and other rights that cannot lawfully be waived remain in effect.</p>
      </section>
      {legal.adopted && (
        <section aria-labelledby="terms-contact">
          <h2 id="terms-contact">Operator, law and contact</h2>
          <p>These terms are governed by the law of {legal.operator.jurisdiction}, subject to mandatory rights applicable to you. Contact {legal.operator.name} at <a href={`mailto:${legal.operator.email}`}>{legal.operator.email}</a>.</p>
        </section>
      )}
      {!legal.adopted && <p>Project support: <a href="mailto:aicotien653@gmail.com">aicotien653@gmail.com</a>.</p>}
    </article>
  );
}
