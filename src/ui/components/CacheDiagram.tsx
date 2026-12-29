/** The cache in one drawing, left to right: you and Claude Code on your computer, the API boundary, and the model with its cache on Anthropic's servers. `kept` names the cache window. */
export function CacheDiagram({ kept }: { kept: string }) {
  const label =
    `Your computer: you talk to Claude Code, which calls the model across the API. Anthropic's servers: the model has a cache, kept ${kept}. ` +
    'Warm: only what is new is read. Cold: the whole conversation is read again.';
  return (
    <figure className="flow" role="img" aria-label={label}>
      <div className="flow-side yours">Your computer</div>
      <div className="flow-box">You</div>
      <div className="flow-step" />
      <div className="flow-box">
        Claude Code<small>on your computer</small>
      </div>
      <div className="flow-boundary">
        <span className="flow-api">API</span>
        <span className="flow-arrow">
          <span>warm: only what is new is read</span>
        </span>
        <span className="flow-arrow cold">
          <span>cold: the whole conversation is read again</span>
        </span>
      </div>
      <div className="flow-side theirs">Anthropic&apos;s servers</div>
      <div className="flow-model">
        <div className="flow-box">Model</div>
        <div className="flow-link" />
        <div className="flow-box">
          Cache<small>kept {kept}</small>
        </div>
      </div>
    </figure>
  );
}
