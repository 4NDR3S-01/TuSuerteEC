import 'server-only';

import { encryptText } from './crypto';

export type BankAccountInput = { bankName: string; accountType: string; accountNumber: string };

/** Error con mensaje apto para mostrar */
export class BankAccountError extends Error {}

/** Valida la cuenta donde la persona recibe su dinero y la deja lista para guardar, con el número cifrado */
export function parseBankAccount(input: BankAccountInput | undefined) {
  const bankName = String(input?.bankName ?? '').trim();
  if (bankName.length < 3 || bankName.length > 80) throw new BankAccountError('Indica el nombre del banco o cooperativa.');
  if (!['savings', 'checking'].includes(input!.accountType)) throw new BankAccountError('Elige el tipo de cuenta.');
  const accountNumber = String(input!.accountNumber ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6,20}$/.test(accountNumber)) throw new BankAccountError('El número de cuenta debe tener entre 6 y 20 dígitos.');
  return { bank_name: bankName, account_type: input!.accountType, account_number_enc: encryptText(accountNumber), account_last4: accountNumber.slice(-4) };
}
