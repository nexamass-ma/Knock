// Sandbox product catalogue, ported from the Flutter prototype
// (lib/sandbox/catalog.dart). In production every list here comes from the
// pricing engine and partner APIs (Breet, 9PSB, bill aggregators), never
// from the app bundle.

export type GiftBrand = {
  id: string;
  name: string;
  category: string;
  glyph: string;
  color: string;
  rates: Record<string, number>; // NGN per 1 unit of card currency (physical)
  sendable: boolean;
};

export const giftBrands: GiftBrand[] = [
  { id: 'apple', name: 'Apple', category: 'Entertainment', glyph: '', color: '#1D1D1F', rates: { USD: 1500, GBP: 1780, CAD: 1010, EUR: 1520 }, sendable: true },
  { id: 'amazon', name: 'Amazon', category: 'Shopping', glyph: 'a', color: '#FF9900', rates: { USD: 1420, GBP: 1700, EUR: 1450, CAD: 960 }, sendable: true },
  { id: 'steam', name: 'Steam', category: 'Gaming', glyph: 'S', color: '#1B2838', rates: { USD: 1460, GBP: 1720, EUR: 1480, CAD: 990 }, sendable: true },
  { id: 'google_play', name: 'Google Play', category: 'Entertainment', glyph: 'G', color: '#34A853', rates: { USD: 1180, GBP: 1420 }, sendable: true },
  { id: 'razer', name: 'Razer Gold', category: 'Gaming', glyph: 'R', color: '#44D62C', rates: { USD: 1350 }, sendable: true },
  { id: 'sephora', name: 'Sephora', category: 'Shopping', glyph: 'S', color: '#000000', rates: { USD: 1240, CAD: 860 }, sendable: true },
  { id: 'ebay', name: 'eBay', category: 'Shopping', glyph: 'e', color: '#E53238', rates: { USD: 1260, GBP: 1500 }, sendable: true },
  { id: 'xbox', name: 'Xbox', category: 'Gaming', glyph: 'X', color: '#107C10', rates: { USD: 1280, GBP: 1520 }, sendable: true },
  { id: 'playstation', name: 'PlayStation', category: 'Gaming', glyph: 'P', color: '#2E6DB4', rates: { USD: 1300, GBP: 1540 }, sendable: true },
  { id: 'vanilla', name: 'Vanilla Visa', category: 'Prepaid cards', glyph: 'V', color: '#C99A2E', rates: { USD: 1150 }, sendable: false },
  { id: 'amex', name: 'American Express', category: 'Prepaid cards', glyph: 'AX', color: '#2E77BC', rates: { USD: 1180 }, sendable: false },
];

export const brandById = (id: string) => giftBrands.find((b) => b.id === id)!;

/** e-code cards trade a little lower than physical cards. */
export const cardTypeFactor: Record<string, number> = { physical: 1, ecode: 0.97 };
export const sendDenominations = [10, 25, 50, 100, 200, 500];
export const currencySymbols: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', CAD: 'CA$', AUD: 'A$', NGN: '₦' };

export type CryptoAsset = { symbol: string; name: string; usd: number; decimals: number; color: string; glyph: string; network: string };

export const cryptoAssets: CryptoAsset[] = [
  { symbol: 'BTC', name: 'Bitcoin', usd: 96420, decimals: 8, color: '#F7931A', glyph: '₿', network: 'Bitcoin' },
  { symbol: 'ETH', name: 'Ethereum', usd: 3380, decimals: 6, color: '#627EEA', glyph: 'Ξ', network: 'Ethereum (ERC-20)' },
  { symbol: 'USDT', name: 'Tether', usd: 1, decimals: 2, color: '#26A17B', glyph: '₮', network: 'Tron (TRC-20)' },
  { symbol: 'USDC', name: 'USD Coin', usd: 1, decimals: 2, color: '#2775CA', glyph: '$', network: 'Base' },
  { symbol: 'SOL', name: 'Solana', usd: 182, decimals: 4, color: '#9945FF', glyph: '◎', network: 'Solana' },
];

export const cryptoBySymbol = (s: string) => cryptoAssets.find((a) => a.symbol === s.toUpperCase());

/** NGN per USD for crypto trades (sandbox). The spread is Knock's margin. */
export const cryptoBuyNgnPerUsd = 1585;
export const cryptoSellNgnPerUsd = 1535;

/** Dollar balance rates (sandbox). In production each quote comes from Daya with a rate_id. */
export const usdBuyNgn = cryptoBuyNgnPerUsd;
export const usdSellNgn = cryptoSellNgnPerUsd;
export const eurUsd = 1.08;

export type Plan = { id: string; name: string; price: number; detail?: string };
export type Biller = { id: string; name: string; color?: string; plans?: Plan[] };

export const networks: Biller[] = [
  { id: 'mtn', name: 'MTN', color: '#FFCC00' },
  { id: 'airtel', name: 'Airtel', color: '#E40000' },
  { id: 'glo', name: 'Glo', color: '#50B848' },
  { id: '9mobile', name: '9mobile', color: '#006B3F' },
];

export const dataPlans: Plan[] = [
  { id: 'd1', name: '1GB', price: 500, detail: '1 day' },
  { id: 'd2', name: '2GB', price: 1200, detail: '7 days' },
  { id: 'd3', name: '5GB', price: 2500, detail: '30 days' },
  { id: 'd4', name: '10GB', price: 4500, detail: '30 days' },
  { id: 'd5', name: '25GB', price: 9000, detail: '30 days' },
];

export const discos: Biller[] = [
  { id: 'ikeja', name: 'Ikeja Electric' },
  { id: 'eko', name: 'Eko Electricity' },
  { id: 'abuja', name: 'Abuja Electricity' },
  { id: 'ibadan', name: 'Ibadan Electricity' },
  { id: 'enugu', name: 'Enugu Electricity' },
];

export const cableProviders: Biller[] = [
  {
    id: 'dstv',
    name: 'DStv',
    plans: [
      { id: 'padi', name: 'Padi', price: 4400 },
      { id: 'yanga', name: 'Yanga', price: 6000 },
      { id: 'confam', name: 'Confam', price: 11000 },
      { id: 'compact', name: 'Compact', price: 19000 },
      { id: 'premium', name: 'Premium', price: 44500 },
    ],
  },
  {
    id: 'gotv',
    name: 'GOtv',
    plans: [
      { id: 'smallie', name: 'Smallie', price: 1900 },
      { id: 'jolli', name: 'Jolli', price: 5800 },
      { id: 'supa', name: 'Supa', price: 9600 },
    ],
  },
  {
    id: 'startimes',
    name: 'StarTimes',
    plans: [
      { id: 'nova', name: 'Nova', price: 2100 },
      { id: 'basic', name: 'Basic', price: 4000 },
    ],
  },
];

export const bettingProviders: Biller[] = [
  { id: 'sportybet', name: 'SportyBet', color: '#E41827' },
  { id: 'bet9ja', name: 'Bet9ja', color: '#0B8B3E' },
  { id: 'betking', name: 'BetKing', color: '#1C3D8F' },
  { id: '1xbet', name: '1xBet', color: '#1A5DA8' },
];

// Nigerian banks and payment institutions with their transfer codes, as used by
// Paystack/NIBSS bank resolution. Sorted by name; most used banks first in pickers.
export const banks: [string, string][] = [
  ['044', 'Access Bank'],
  ['063', 'Access Bank (Diamond)'],
  ['565', 'Carbon'],
  ['023', 'Citibank Nigeria'],
  ['050', 'Ecobank Nigeria'],
  ['51318', 'FairMoney Microfinance Bank'],
  ['070', 'Fidelity Bank'],
  ['011', 'First Bank of Nigeria'],
  ['214', 'First City Monument Bank'],
  ['00103', 'Globus Bank'],
  ['058', 'Guaranty Trust Bank'],
  ['030', 'Heritage Bank'],
  ['301', 'Jaiz Bank'],
  ['082', 'Keystone Bank'],
  ['50211', 'Kuda Bank'],
  ['303', 'Lotus Bank'],
  ['50515', 'Moniepoint MFB'],
  ['120001', '9mobile 9Payment Service Bank (9PSB)'],
  ['999992', 'OPay'],
  ['107', 'Optimus Bank'],
  ['999991', 'PalmPay'],
  ['104', 'Parallex Bank'],
  ['076', 'Polaris Bank'],
  ['105', 'PremiumTrust Bank'],
  ['101', 'Providus Bank'],
  ['106', 'Signature Bank'],
  ['221', 'Stanbic IBTC Bank'],
  ['068', 'Standard Chartered Bank'],
  ['232', 'Sterling Bank'],
  ['100', 'Suntrust Bank'],
  ['302', 'TAJBank'],
  ['102', 'Titan Trust Bank'],
  ['032', 'Union Bank of Nigeria'],
  ['033', 'United Bank for Africa'],
  ['215', 'Unity Bank'],
  ['566', 'VFD Microfinance Bank'],
  ['035', 'Wema Bank'],
  ['057', 'Zenith Bank'],
];
const bankAlias: Record<string, string> = { '090267': '50211' };
export const bankName = (code: string) => banks.find((b) => b[0] === (bankAlias[code] ?? code))?.[1] ?? 'Bank';

/** [Guess] Limits are placeholders until compliance sets them. */
export const tierRules = [
  { tier: 0, name: 'Unverified', daily: 0, canWithdraw: false },
  { tier: 1, name: 'Basic', daily: 500_000, canWithdraw: false },
  { tier: 2, name: 'Verified', daily: 10_000_000, canWithdraw: true },
  { tier: 3, name: 'Advanced', daily: 50_000_000, canWithdraw: true },
];
