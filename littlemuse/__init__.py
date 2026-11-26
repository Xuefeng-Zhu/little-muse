"""Little Muse — a household AI agent on a $10 budget (M1).

Every model call goes through littlemuse.ember_client.EmberClient,
the single choke point for pricing, caps, and the spend ledger.
The model is always muse-ember-1.0 via the Meta Model API.
"""

__version__ = "1.0.0"
