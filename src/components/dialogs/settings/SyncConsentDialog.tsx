import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { t, useT } from '@/i18n/i18n';
import { PrivacyLink } from './SignInDialog';

export interface SyncConsentDialogProps {
  open: boolean;
  onAccept(): void;
  onDecline(): void;
}

/** Explicit consent before the feed list is uploaded for the first time. Declining (or Escape) uploads nothing. */
export function SyncConsentDialog({ open, onAccept, onDecline }: SyncConsentDialogProps) {
  useT();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDecline();
      }}
      title={t('cloud.consentTitle')}
      footer={
        <>
          <Button variant="ghost" className="min-h-11" onClick={onDecline}>
            {t('cloud.notNow')}
          </Button>
          <Button variant="primary" className="min-h-11" onClick={onAccept}>
            {t('cloud.turnOn')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-silver">
        <p>{t('cloud.consentIntro')}</p>
        <ul className="flex list-disc flex-col gap-1.5 ps-5">
          <li>{t('cloud.consentWhat')}</li>
          <li>{t('cloud.consentNever')}</li>
          <li>{t('cloud.consentWhere')}</li>
          <li>{t('cloud.consentCare')}</li>
          <li>{t('cloud.consentStop')}</li>
        </ul>
        <PrivacyLink />
      </div>
    </Dialog>
  );
}
