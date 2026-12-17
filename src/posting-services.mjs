// Apply the supplement once per offered package (including a fixed Story tier).
// Ordinary quantity multipliers and the payment code are applied afterwards.
export const tutoring = {
  id: 'les-privat',
  name: 'Promosi Les Privat',
  surcharge: 2500,
};

export function serviceNavigation(path, isTutoring) {
  const anchor = path === '/' ? '#pilih-paket' : '#paket-kota';
  return '<nav class="pl-services" aria-label="Jenis iklan">' +
    '<a data-posting="loker" href="' + path + anchor + '"' + (!isTutoring ? ' aria-current="true"' : '') + '>Posting Loker Guru</a>' +
    '<a data-posting="' + tutoring.id + '" href="' + path + '?service=' + tutoring.id + anchor + '"' + (isTutoring ? ' aria-current="true"' : '') + '>' + tutoring.name + '</a></nav>';
}
