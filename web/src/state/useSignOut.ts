import { failureMessage } from '../api/client';
import { useToast } from '../components/ui';
import { useT } from '../i18n';
import { useSession } from './session';

/** Sign out, and say so when the server could not be told. */
export function useSignOut(): () => void {
  const { logout } = useSession();
  const toast = useToast();
  const t = useT();
  return () =>
    void logout().catch((err) =>
      toast.show(failureMessage(err, t('people.manage.signOutFailed'), t)),
    );
}
