import { SecuritySettings } from "./DesktopTools";
import { PrivacySettings, ArchiveSettings } from "./PrivacyArchiveSettings";
export default function SettingsModal() {
  return (
    <>
      <PrivacySettings />
      <ArchiveSettings />
      <SecuritySettings />
    </>
  );
}
