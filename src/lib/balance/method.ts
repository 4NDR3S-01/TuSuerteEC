/** El saldo figura como un método de pago fijo: así cada compra dice con qué se pagó. No se elige ni se edita en Cobros. */
export const BALANCE_METHOD_ID = '00000000-0000-4000-8000-000000005a1d';
export const BALANCE_METHOD_TYPE = 'balance';
export const TOPUP = 'balance_topup';

export const paidWithBalance = (payment: { payment_method_id: string }) => payment.payment_method_id === BALANCE_METHOD_ID;
