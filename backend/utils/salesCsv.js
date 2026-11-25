const HEADERS = [
  "date",
  "product_id",
  "brand",
  "category",
  "units_sold",
  "promotion_flag",
];
const validDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number(value.slice(0, 4)) > 0 &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const records = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false;
  const finish = () => {
    row.push(field.trim());
    if (row.some(Boolean)) records.push(row);
    row = [];
    field = "";
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else field += c;
    } else if (c === '"') {
      if (field || closed) throw new Error("Malformed CSV quoting");
      quoted = true;
    } else if (c === ",") {
      row.push(field.trim());
      field = "";
      closed = false;
    } else if (c === "\n" || c === "\r") {
      finish();
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else {
      if (closed && c.trim())
        throw new Error("Unexpected text after closing quote");
      field += c;
    }
  }
  if (quoted) throw new Error("Unclosed quoted field");
  finish();
  return records;
}

function validateCsv(text) {
  const records = parseCsv(text);
  const headers = records.shift() || [];
  const identifier = headers.includes("sku") ? "sku" : "product_id";
  const requiredHeaders = HEADERS.map((h) =>
    h === "product_id" ? identifier : h,
  );
  if (
    headers.length !== HEADERS.length ||
    new Set(headers).size !== HEADERS.length ||
    requiredHeaders.some((h) => !headers.includes(h))
  )
    throw new Error("Required CSV headers: " + requiredHeaders.join(","));
  if (!records.length || records.length > 10000)
    throw new Error("CSV must contain between 1 and 10,000 sales rows");
  const errors = [],
    seen = new Set();
  const rows = records.map((values, index) => {
    const row = Object.fromEntries(headers.map((h, i) => [h, values[i] || ""]));
    row.row = index + 2;
    const fail = (message) => errors.push({ row: row.row, message });
    if (values.length !== headers.length) fail("Expected six columns");
    if (
      !validDate(row.date) ||
      row.date >
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kuala_Lumpur",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date())
    )
      fail("date must be a real YYYY-MM-DD date, today or earlier");
    if (
      identifier === "sku" &&
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(row.sku)
    )
      fail("Invalid SKU");
    if (
      identifier === "product_id" &&
      (!/^[1-9]\d*$/.test(row.product_id) ||
        Number(row.product_id) > 2147483647)
    )
      fail("product_id must be a positive integer");
    if (!/^\d+$/.test(row.units_sold) || Number(row.units_sold) > 2147483647)
      fail("units_sold must be a nonnegative integer");
    if (!["0", "1"].includes(row.promotion_flag))
      fail("promotion_flag must be 0 or 1");
    for (const key of ["brand", "category"])
      if (!row[key] || row[key].length > 100)
        fail(key + " is required and must be at most 100 characters");
    const key = row[identifier] + ":" + row.date;
    if (seen.has(key)) fail("Duplicate product/date in CSV");
    seen.add(key);
    return row;
  });
  return { rows, errors };
}
module.exports = { validateCsv, validDate, parseCsv };
