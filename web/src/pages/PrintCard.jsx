import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApi, ErrorNote } from '../util.jsx';
import { cardDataUrl, cardPdfUrl } from '../cardRenderer.js';

const isMac = /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);

/** Printable / downloadable Yard Burger membership card (CR80, credit-card size). */
export default function PrintCard() {
  const { id } = useParams();
  const { data, error } = useApi(`/api/admin/cards/${id}`);
  const [img, setImg] = useState('');
  const [renderError, setRenderError] = useState(null);

  const card = data && {
    name: data.memberName, cardNumber: data.card.cardNumber, qr: data.card.qr,
    since: data.memberSince, timezone: data.timezone,
  };

  useEffect(() => {
    if (!data) return;
    cardDataUrl({
      name: data.memberName, cardNumber: data.card.cardNumber, qr: data.card.qr,
      since: data.memberSince, timezone: data.timezone,
    }).then(setImg, setRenderError);
  }, [data]);

  // Card printer (Badgy100): open an exact-size PDF of the card in a new tab; printing that PDF
  // always comes out full size, unlike printing the web page (Safari shrinks or splits it).
  const [pdfBusy, setPdfBusy] = useState(false);
  const printCardPdf = async () => {
    const tab = window.open('', '_blank'); // opened right away so the browser doesn't block it
    setPdfBusy(true);
    try {
      const url = await cardPdfUrl(card, { autoPrint: true });
      if (tab) tab.location.href = url;
      else {
        const a = document.createElement('a');
        a.href = url; a.download = `YardBurger_card_${data.card.cardNumber}.pdf`; a.click();
      }
      api(`/api/admin/cards/${id}/printed`, { method: 'POST' }).catch(() => {});
    } catch (e) {
      tab?.close();
      setRenderError(e);
    } finally { setPdfBusy(false); }
  };

  const downloadPdf = async () => {
    const a = document.createElement('a');
    a.href = await cardPdfUrl(card);
    a.download = `YardBurger_card_${data.card.cardNumber}.pdf`;
    a.click();
  };

  if (error) return <div className="pad"><ErrorNote error={error} /></div>;
  if (!data) return <p className="pad muted">Loading…</p>;
  const revoked = data.card.status !== 'active';

  return (
    <div className="print-page">
      <div className="no-print print-bar">
        <span>{revoked ? '⚠ This card has been deactivated — do not print.'
          : isMac ? 'Print card opens the card as a PDF in a new tab. If the print window does not open by itself, press ⌘P there. Steps below.'
          : 'Print card opens the card as a PDF in a new tab. If the print window does not open by itself, press Ctrl+P. Choose the Badgy100, paper “Card”, Landscape, Scale 100%.'}</span>
        {!revoked && (
          <div className="row gap">
            <button className="btn btn-primary" onClick={printCardPdf} disabled={!img || pdfBusy}>{pdfBusy ? 'Preparing…' : 'Print card'}</button>
            <button className="btn" onClick={downloadPdf} disabled={!img}>Download card (PDF)</button>
          </div>
        )}
      </div>
      {isMac && !revoked && (
        <details className="no-print card pad mac-print" open={!localStorage.getItem('cc_mac_print_ok')}>
          <summary><b>🖨 Printing on a Mac (iMac / MacBook)</b></summary>
          <ol>
            <li>Click <b>Print card</b>. The card opens in a new tab. If the print window doesn't appear, press <b>⌘P</b>.</li>
            <li>Printer: choose <b>Badgy100</b>.</li>
            <li>Click <b>Show Details</b> at the bottom (the Mac hides the paper settings until you do).</li>
            <li>Paper Size: <b>CR80</b> (or “Card”). Orientation: <b>Landscape</b>. Scale: <b>100%</b> — turn off “Scale to Fit”.</li>
            <li><b>Do this once, then it's one click:</b> open the <b>Presets</b> menu → <b>Save Current Settings as Preset…</b> → name it <b>Yard Burger Card</b>.
              Next time just pick that preset and press <b>Print</b>.</li>
          </ol>
          <p className="muted small">Card comes out small, cut off or on the wrong paper? The paper size is still on Letter/A4 — repeat steps 3–4.
            If the new tab stays blank in Safari, use <b>Download card (PDF)</b>, open the file (it opens in Preview) and press ⌘P.</p>
          <button className="btn btn-s" onClick={(e) => { localStorage.setItem('cc_mac_print_ok', '1'); e.target.closest('details').open = false; }}>Got it — my preset is saved</button>
        </details>
      )}
      <ErrorNote error={renderError} />
      {img ? <div className="card-cut"><img className="member-card-img" src={img} alt={`Membership card for ${data.memberName}`} /></div>
        : <p className="muted center">Preparing card…</p>}
      <p className="no-print muted center">This QR is linked to the same account as the member's phone QR — either one works.</p>
    </div>
  );
}
