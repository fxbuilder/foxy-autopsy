import type { Metadata } from 'next';
import { legalStatus } from '../../src/server/live-agreement.ts';
import { liveAgreementVersion } from '../../src/shared/legal.ts';

export const metadata: Metadata = { title: 'Privacy Policy | FOXY AUTOPSY' };
export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  const legal = legalStatus();
  return (
    <article className="panel compliance-document" aria-labelledby="privacy-heading">
      <h1 id="privacy-heading">FOXY AUTOPSY Privacy Policy</h1>
      {legal.adopted
        ? <p>Version {liveAgreementVersion} · Effective {legal.operator.effectiveDate} · Controller: {legal.operator.name}</p>
        : <p>Proposed version {liveAgreementVersion}. Operator identity and host log handling require confirmation. Live investigations are closed. Privacy and support contact: <a href="mailto:aicotien653@gmail.com">aicotien653@gmail.com</a>.</p>}

      <section aria-labelledby="privacy-reports">
        <h2 id="privacy-reports">Investigations and provider requests</h2>
        <p>For a live investigation, FOXY collects the Solana mint address and profile you submit. FOXY selects the public blockchain addresses and transaction identifiers needed to build the requested report. CoinGecko and the configured Solana RPC gateway receive the lookup parameters needed for their respective requests from the FOXY server. FOXY does not send your browser IP address, agreement cookie or acceptance to those providers. Those providers process queries under their own terms. The <a href="https://www.coingecko.com/en/privacy">CoinGecko Privacy Policy</a> describes its processing. The approved public-deployment RPC configuration uses the <a href="https://solana.com/developers/docs/references/clusters">Solana public mainnet RPC</a>.</p>
        <p>The proposed public deployment runs on Oracle Cloud in Singapore. Internet delivery and provider processing may take place in other jurisdictions. The operator uses this data to answer investigations, protect the service and enforce provider quotas. Synthetic demonstrations use built-in invented data and do not query these providers.</p>
      </section>
      <section aria-labelledby="privacy-access">
        <h2 id="privacy-access">Network identity and agreement cookie</h2>
        <p>The HTTPS listener sees your connection IP address. It derives a keyed pseudonymous identifier and uses it to verify requests and enforce access, rate and concurrency limits. The FOXY application does not store raw client IP addresses in its quota ledger or agreement cookie. Admission bookkeeping is kept in memory. Rate accounting uses a one-minute window and stale entries are cleared during later admission checks or when the process ends.</p>
        <p>After explicit acceptance, FOXY sets a first-party, HTTP-only cookie called <code>foxy_live_agreement</code>, scoped to its API. In public operation it is Secure and SameSite Strict. The signed value records expiry and proves acceptance of the current version for the verified browser connection identity. It contains no raw IP address or wallet address. It lasts up to eight hours. A changed version, changed peer identity, expiry or removal of the cookie requires a new acceptance. FOXY keeps no separate persistent consent database. You can remove the cookie through your browser settings.</p>
      </section>
      <section aria-labelledby="privacy-retention">
        <h2 id="privacy-retention">Temporary state, storage and logs</h2>
        <p>The app processes provider responses transiently and has no persistent report history or raw provider-response archive. Its default server-side cache lifetimes are one minute for live CoinGecko data and ten minutes for metadata and Solana RPC results. Live caches are bounded by the grant cutoff. Lifecycle references and chart reuse last at most five minutes and can end earlier when the report is no longer available or the grant expires. The browser displays the report in its current page and keeps reusable chart state in memory.</p>
        <p>The SQLite quota ledger keeps the provider name, fixed window size, window start and aggregate charged count, without user or mint identifiers. It persists between restarts and updates its rows as quota windows change. The personal watchlist stores addresses and labels you choose in browser local storage. Remove entries or clear site data to delete it. FOXY adds no third-party analytics or advertising cookies.</p>
        <p>The host and network can process connection metadata, including IP addresses. FOXY’s production application emits operational events such as time, service status and provider quota errors. Its standard event logs do not include investigation payloads, API credentials or agreement cookies.</p>
        {legal.adopted
          ? <p>Operator-confirmed hosting and log handling and retention: {legal.operator.logPolicy}</p>
          : <p>Before adoption, the operator must confirm infrastructure logging, access and retention, including relevant Oracle Cloud, firewall, SSH and system journal settings.</p>}
      </section>
      <section aria-labelledby="privacy-rights">
        <h2 id="privacy-rights">Choices, disclosures and questions</h2>
        <p>You can use the public pages and synthetic demonstrations without accepting live-investigation terms. You can ask about access, correction, deletion or other applicable privacy rights. Public blockchain records remain available independently of FOXY. External links lead to services with their own privacy practices.</p>
        {legal.adopted && <p>For privacy requests, contact {legal.operator.name} at <a href={`mailto:${legal.operator.email}`}>{legal.operator.email}</a>.</p>}
      </section>
    </article>
  );
}
