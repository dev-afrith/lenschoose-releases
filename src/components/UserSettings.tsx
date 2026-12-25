import type { ComponentProps } from 'react';
import { SettingsPage } from './SettingsPage';

export function UserSettings(props: Omit<ComponentProps<typeof SettingsPage>, 'staffCount' | 'renderAdminSubpage'>) {
  return <SettingsPage {...props} />;
}
