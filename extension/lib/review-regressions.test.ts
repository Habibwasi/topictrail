import { expect, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { signInAs } from "../test/helpers";
import { CONSENT_VERSION } from "./consentVersion";
import { ConsentManager } from "./consentManager";
import { ExtensionStorage } from "./extensionStorage";

test("review: renewing old consent must require a separate tracking choice", async () => {
 fakeBrowser.reset();
 await signInAs();
 await ExtensionStorage.updateSettings({trackingPaused: false});
 await ExtensionStorage.setConsent({record:{consentVersion: CONSENT_VERSION+"-old",allowedTypes:["VIDEO"],givenAt:new Date().toISOString()},synced:true});
 expect(await ConsentManager.hasActiveConsent()).toBe(false);
 await ConsentManager.requestOptIn(["VIDEO"]);
 expect((await ExtensionStorage.getSettings()).trackingPaused).toBe(true);
});

test("review: independently loaded extension contexts must preserve both queue writes", async () => {
 fakeBrowser.reset();
 await signInAs();
 vi.resetModules();
 const a = (await import("./extensionStorage")).ExtensionStorage;
 vi.resetModules();
 const b = (await import("./extensionStorage")).ExtensionStorage;
 const fields={platform:"WEB" as const,sourceUrl:"https://example.com",title:"A",contentType:"ARTICLE" as const,capturedAt:new Date().toISOString(),events:[{occurredAt:new Date().toISOString(),metric:"DWELL" as const,observedValue:30,thresholdValue:20,ruleVersion:"dwell-v1"}]};
 await Promise.all([a.savePending({...fields,clientItemId:"a"}), b.savePending({...fields,clientItemId:"b"})]);
 expect((await a.loadPending()).map(x=>x.clientItemId).sort()).toEqual(["a","b"]);
});
