import { useRef } from 'react';
import {
  ApiError,
  approveBill,
  cancelAppointment,
  cancelBill,
  getBill,
  normalizeAccountDraft,
  reserveBillImage,
  resetStaffPassword,
  saveAppointment,
  saveAccount,
  saveBill,
  saveCommission,
  updateAccount,
  updateAppointment,
  uploadBillImage,
  uploadBillThumbnail,
  type AppointmentChange,
  type AccountChange,
  type AccountDraft,
  type CommissionDraft,
  type WorkspaceData,
} from './adminApi';
import { prepareBillThumbnail } from './billPhoto';
import type { AppointmentDraft, AppointmentRow, BillDraft, BillRow } from './model';

export function useAdminActions({
  signal,
  refresh,
  revoke,
  showSavedAppointment,
  showSavedBill,
}: {
  signal: AbortSignal;
  refresh: () => Promise<WorkspaceData | undefined>;
  revoke: (error: ApiError) => void;
  showSavedAppointment: (row: AppointmentRow) => void;
  showSavedBill: (row: BillRow) => void;
}) {
  const attempts = useRef(new Map<string, { body: string; key: string }>());

  async function write<T>(
    operation: string,
    body: object,
    send: (key: string) => Promise<T>,
    showSaved?: (result: T) => void,
  ) {
    const payload = JSON.stringify(body);
    const previous = attempts.current.get(operation);
    const attempt =
      previous?.body === payload
        ? previous
        : { body: payload, key: crypto.randomUUID() };
    attempts.current.set(operation, attempt);
    try {
      const result = await send(attempt.key);
      if (attempts.current.get(operation) === attempt)
        attempts.current.delete(operation);
      if (showSaved) {
        signal.throwIfAborted();
        showSaved(result);
        void refresh().catch(() => {
          // Already handled by the workspace, including an expired session.
        });
        return { result, data: undefined };
      }
      return { result, data: await refresh() };
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) revoke(error);
        if (
          error.status === 409 &&
          (error.code === 'STATE_CHANGED' || error.code === 'BILL_EXISTS')
        )
          await refresh();
      }
      throw error;
    }
  }

  return {
    addAccount(body: AccountDraft) {
      const payload = normalizeAccountDraft(body);
      return write('create-account', payload, (key) => saveAccount(payload, key, signal));
    },
    changeAccount(id: string, body: AccountChange) {
      return write(`edit-account:${id}`, body, (key) => updateAccount(id, body, key, signal));
    },
    changeCommission(id: string, body: CommissionDraft) {
      return write(`set-commission:${id}`, body, (key) => saveCommission(id, body, key, signal));
    },
    resetStaffPassword(id: string, username?: string) {
      const normalized = username?.trim().toLowerCase() || undefined;
      const body = normalized ? { username: normalized } : {};
      return write(`reset-password:${id}`, body, (key) => resetStaffPassword(id, key, signal, normalized));
    },
    addAppointment(draft: AppointmentDraft & { customerId?: string }) {
      return write(
        'create-appointment',
        draft,
        (key) => saveAppointment(draft, key, signal),
        showSavedAppointment,
      );
    },
    editAppointment(
      { id, revision }: AppointmentRow,
      draft: AppointmentChange,
    ) {
      const body = { ...draft, revision };
      return write(
        `edit-appointment:${id}`,
        body,
        (key) => updateAppointment(id, body, key, signal),
        showSavedAppointment,
      );
    },
    cancelAppointment({ id, revision }: AppointmentRow) {
      const body = { revision };
      return write(
        `cancel-appointment:${id}`,
        body,
        (key) => cancelAppointment(id, body, key, signal),
        showSavedAppointment,
      );
    },
    addBill(draft: BillDraft) {
      return write(
        `create-bill:${draft.appointmentId}`,
        draft,
        (key) => saveBill(draft, key, signal),
        showSavedBill,
      );
    },
    reserveBillImage(id: string, uploadKey: string) {
      const body = { uploadKey };
      return write(
        `add-bill-image:${id}`,
        body,
        (key) => reserveBillImage(id, body, key, signal),
        showSavedBill,
      );
    },
    async approveBill(id: string) {
      try {
        return {
          ...(await write(
            `approve-bill:${id}`,
            {},
            (key) => approveBill(id, key, signal),
            showSavedBill,
          )),
          alreadyApproved: false,
        };
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'STATE_CHANGED'))
          throw error;
        const result = await getBill(id, signal);
        if (result.status !== 'approved') throw error;
        showSavedBill(result);
        void refresh().catch(() => {
          // Already handled by the workspace, including an expired session.
        });
        return { result, data: undefined, alreadyApproved: true };
      }
    },
    cancelBill(id: string, reason: string) {
      const body = { reason };
      return write(
        `cancel-bill:${id}`,
        body,
        (key) => cancelBill(id, reason, key, signal),
        showSavedBill,
      );
    },
    async upload(billId: string, imageId: string, blob: Blob, key: string) {
      try {
        const image = await uploadBillImage(billId, imageId, blob, key, signal);
        if (image.thumbnailUpload) {
          void prepareBillThumbnail(blob)
            .then((thumbnail) => uploadBillThumbnail(billId, imageId, thumbnail, key, signal))
            .catch(() => {
              // The original is ready. The image endpoint can show it when the thumbnail is missing.
            });
        }
        return image;
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          revoke(error);
        }
        throw error;
      }
    },
  };
}

export type AdminActions = ReturnType<typeof useAdminActions>;
