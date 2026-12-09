import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApi, ErrorNote } from '../util.jsx';
import { cardDataUrl, cardPdfUrl } from '../cardRenderer.js';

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
      const url = await cardPdfUrl(card);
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
          : 'Print card opens the card as a PDF in a new tab. There press ⌘P (Ctrl+P), choose the Badgy100, paper “Card”, Landscape, Scale 100%.'}</span>
        {!revoked && (
          <div className="row gap">
            <button className="btn btn-primary" onClick={printCardPdf} disabled={!img || pdfBusy}>{pdfBusy ? 'Preparing…' : 'Print card'}</button>
            <button className="btn" onClick={downloadPdf} disabled={!img}>Download card (PDF)</button>
          </div>
        )}
      </div>
      <ErrorNote error={renderError} />
      {img ? <div className="card-cut"><img className="member-card-img" src={img} alt={`Membership card for ${data.memberName}`} /></div>
        : <p className="muted center">Preparing card…</p>}
      <p className="no-print muted center">This QR is linked to the same account as the member's phone QR — either one works.</p>
    </div>
  );
}
