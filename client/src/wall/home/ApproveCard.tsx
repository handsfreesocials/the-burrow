/**
 * To approve: asks that Claude picks out of Beth's WhatsApp and the school's
 * emails wait here until someone taps Add or dismisses them. The lane that
 * fills it (the Notion inbox sync) is not built yet, so for now the card only
 * ever says, truthfully, that nothing is waiting.
 */
export function ApproveCard() {
  return (
    <section className="wall-card wall-approve" data-wall-card="approve" aria-label="To approve">
      <h2 className="wall-label">To approve <em>0 waiting</em></h2>
      <div className="wall-approve-empty">
        <b>Nothing waiting</b>
        <span>Asks from WhatsApp and school emails will land here for a tap.</span>
      </div>
    </section>
  );
}
