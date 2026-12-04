const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

export function rupiah(amount: number) {
  return idr.format(amount);
}
