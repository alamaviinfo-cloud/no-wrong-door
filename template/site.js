// Starts the assistant inside the page. The page works without it.
// Based on the agentify-website template by Cognizant AI Lab (Apache-2.0).
export class AssistantMount {
  static GREETING = "Hello. Tell me what you need, in any language. I will check our days first, and ask a neighbour when we cannot help in time. Please leave out names and phone numbers.";

  /** This page has no action that cannot be undone: a person sends requests, not the assistant. */
  static DIALOGS = {};

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const { engine } = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      const defaultReview = engine.onActionConfirm;
      engine.onActionConfirm = async (items) => {
        const confirmed = await defaultReview(items);
        AssistantMount.keepFocusInChat();
        return confirmed;
      };
      const defaultConsent = engine.onConsent;
      engine.onConsent = async (info) => {
        const answer = defaultConsent(info);
        AssistantMount.focusConsentCard();
        const decision = await answer;
        AssistantMount.keepFocusInChat();
        return decision;
      };
      if (AssistantMount.needsKey(engine)) {
        status.textContent = "The assistant needs your AI provider key. Add it in AI model settings below. The question at the top works without it.";
      } else {
        status.textContent = "The assistant is ready.";
        AssistantMount.greet();
      }
      return engine;
    } catch (error) {
      status.textContent = "The assistant could not load. The question at the top still works.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /** Name the newest consent card for screen readers, and focus it unless a form is in use. */
  static focusConsentCard() {
    const card = [...document.querySelectorAll("#ns-msgs .ns-consent")].at(-1);
    const title = card?.querySelector(".ns-consent-title");
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
