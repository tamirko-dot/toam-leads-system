import { NextRequest } from "next/server";

// Served as the paste-in snippet for web3d (site-owner-request-list.md item 1).
// Deriving the iframe origin from the request itself (not hardcoded) means this
// keeps working across dev/staging/prod without touching the pasted snippet.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const js = `(function () {
  var container = document.getElementById("toam-lead-form");
  if (!container) return;

  // UTM params live on the PARENT page's URL (toam.co.il, where campaign links
  // land), not on the iframe's own URL — the iframe never sees them unless we
  // forward them explicitly onto its src here.
  var parentParams = new URLSearchParams(window.location.search);
  var forwarded = new URLSearchParams();
  ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (key) {
    var value = parentParams.get(key);
    if (value) forwarded.set(key, value);
  });
  var query = forwarded.toString();

  var iframe = document.createElement("iframe");
  iframe.src = "${origin}/" + (query ? "?" + query : "");
  iframe.title = "טופס פנייה - תואם מימון";
  iframe.style.width = "100%";
  iframe.style.border = "0";
  iframe.style.minHeight = "600px";
  container.appendChild(iframe);

  window.addEventListener("message", function (event) {
    if (!event.data || !event.data.type) return;

    if (event.data.type === "toam-lead-form-resize") {
      iframe.style.height = event.data.height + "px";
    }

    if (event.data.type === "toam-lead-form-submit") {
      // Relayed from inside the iframe into THIS page's dataLayer — the iframe's
      // own window.dataLayer is a different, isolated object and GTM-M744M5N is
      // only loaded here, on the parent toam.co.il page.
      window.dataLayer = window.dataLayer || [];
      var payload = {};
      for (var key in event.data) {
        if (key !== "type") payload[key] = event.data[key];
      }
      window.dataLayer.push(payload);
    }
  });
})();`;

  return new Response(js, {
    headers: { "Content-Type": "application/javascript; charset=utf-8" },
  });
}
