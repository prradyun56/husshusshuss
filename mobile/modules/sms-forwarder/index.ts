import { requireOptionalNativeModule } from "expo";

export type ForwarderStatus = { enabled: boolean; last: string; forwarded: number; pending: number; notifications?: boolean };

type Native = {
  configure(url: string, token: string, user: string, enabled: boolean): Promise<ForwarderStatus>;
  status(): Promise<ForwarderStatus>;
  flush(): Promise<ForwarderStatus>;
  check(sender: string, body: string): Promise<boolean>;
};

export const SmsForwarder = requireOptionalNativeModule<Native>("SmsForwarder");
