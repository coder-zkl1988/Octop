import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "antd";
const UpdateConfig = lazy(
  () => import("../pages/Settings/AdvancedSettings/UpdateConfig"),
);
import { Navigate } from "react-router-dom";
import { useEnterprise } from "./EnterpriseContext";

export const DEVICE_REVOKED_PATH = "/device-revoked";

/** Sends every in-app route to the revoked page once an admin removes this device. */
export default function RevokedGate({ children }: { children: ReactNode }) {
  const { revoked, snapshot } = useEnterprise();
  const { t } = useTranslation();
  if (revoked) return <Navigate to={DEVICE_REVOKED_PATH} replace />;
  if (snapshot?.policy?.upgradeRequired)
    return (
      <div style={{ margin: "8vh auto", maxWidth: 780, padding: 32 }}>
        <Alert
          type="warning"
          message={t("localSettings.approval.upgradeRequired", {
            version: snapshot.policy.upgradeRequired,
          })}
          showIcon
        />
        <Suspense>
          <UpdateConfig />
        </Suspense>
      </div>
    );
  return <>{children}</>;
}
