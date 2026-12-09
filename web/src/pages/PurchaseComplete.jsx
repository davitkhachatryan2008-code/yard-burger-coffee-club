import { useSearchParams } from 'react-router-dom';

/** Stripe Checkout returns here after an in-app purchase. */
export default function PurchaseComplete() {
  const [params] = useSearchParams();
  const ok = params.get('status') === 'success';
  return (
    <div className="login-wrap">
      <div className="card login center">
        <div className="login-mark">{ok ? '✓' : '☕'}</div>
        <h1>{ok ? 'Payment received' : 'Payment cancelled'}</h1>
        <p className="muted">{ok ? 'Your membership is being activated. Return to the app — it will update in a few seconds.' : 'No charge was made. You can return to the app and try again.'}</p>
        <p className="muted small">You can close this window.</p>
      </div>
    </div>
  );
}
