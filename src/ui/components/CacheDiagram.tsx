/** The cache in one drawing, left to right: you, Claude Code on your computer, the API boundary, and the model with its cache. `kept` names the cache window. */
export function CacheDiagram({ kept }: { kept: string }) {
  const label =
    `You talk to Claude Code on your computer, which calls the model across the API. The model has a cache, kept ${kept}. ` +
    'Warm: only what is new is read. Cold: the whole conversation is read again.';
  return (
    <figure className="flow" role="img" aria-label={label}>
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
