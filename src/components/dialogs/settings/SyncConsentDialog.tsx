import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { t, useT } from '@/i18n/i18n';
import { PrivacyLink } from './SignInDialog';

/** Which online list the question is about. */
export type SyncKind = 'feeds' | 'links';

export interface SyncConsentDialogProps {
  kind: SyncKind;
  open: boolean;
  onAccept(): void;
  onDecline(): void;
}

/** Explicit consent before a list is uploaded for the first time. Declining (or Escape) uploads nothing. */
export function SyncConsentDialog({ kind, open, onAccept, onDecline }: SyncConsentDialogProps) {
  useT();
  const prefix = kind === 'feeds' ? 'cloud' : 'cloud.links';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDecline();
      }}
      title={t(`${prefix}.consentTitle`)}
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
        <p>{t(`${prefix}.consentIntro`)}</p>
        <ul className="flex list-disc flex-col gap-1.5 ps-5">
          <li>{t(`${prefix}.consentWhat`)}</li>
          <li>{t(`${prefix}.consentNever`)}</li>
          <li>{t('cloud.consentWhere')}</li>
          <li>{t(`${prefix}.consentCare`)}</li>
          <li>{t('cloud.consentStop')}</li>
        </ul>
        <PrivacyLink />
      </div>
    </Dialog>
  );
}
