-- An app can ask AppBridge to hang up when answering-machine detection reports voicemail, a
-- machine or an IVR (off for every existing app).
ALTER TABLE "applications" ADD COLUMN "amd_hangup_on_machine" BOOLEAN NOT NULL DEFAULT false;
