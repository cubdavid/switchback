"use client";

import { useLayoutEffect } from "react";

// A launch from the LMS ends with the learner's sign-in token after "#" in the address. Browsers
// that block the cookie inside the LMS frame need it: this component moves the token into the
// tab's storage, where the player looks, and takes it out of the address. It renders before the
// player so the token is in place when the player starts.

const TOKEN_KEY = "sb_learner_token";

export function LtiHandoff() {
  useLayoutEffect(() => {
    const match = /^#lt=([A-Za-z0-9._-]+)$/.exec(window.location.hash);
    if (!match) return;
    try {
      window.sessionStorage.setItem(TOKEN_KEY, match[1]);
    } catch {
      // Storage is blocked. The cookie still works where cookies are allowed.
    }
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);
  return null;
}
