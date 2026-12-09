/**
 * Source of `curlIO.expect`, evaluated inside the sandbox (it is not app code).
 * A small Chai-style subset. An unknown word throws, so a typo such as
 * `.to.be.treu` can never pass silently.
 */
export const EXPECT_SOURCE = `(function () {
  const WORDS = ["to", "be", "been", "is", "that", "which", "and", "has", "have", "with", "of", "same"];

  const show = (v) => {
    if (typeof v === "function") return "[function]";
    try {
      const s = JSON.stringify(v);
      if (s === undefined) return String(v);
      return s.length > 200 ? s.slice(0, 200) + "..." : s;
    } catch {
      return String(v);
    }
  };
  const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  const equal = (a, b) => {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || typeOf(a) !== typeOf(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && equal(a[k], b[k]));
  };
  const size = (v) => (typeof v === "string" || Array.isArray(v) ? v.length : Object.keys(Object(v)).length);
  const number = (v) => {
    if (typeof v !== "number") throw new Error("expected a number, got " + show(v));
    return v;
  };

  return function expect(actual) {
    let negate = false, deep = false, byLength = false;
    const api = {};
    const chain = new Proxy(api, {
      get(target, key) {
        if (typeof key === "symbol" || key === "then") return undefined;
        if (!Object.prototype.hasOwnProperty.call(target, key)) throw new Error("Unknown assertion: ." + key);
        return target[key];
      },
    });
    const check = (pass, what) => {
      if (pass === negate) throw new Error("expected " + show(actual) + (negate ? " not " : " ") + what);
      return chain;
    };
    const getter = (name, fn) => Object.defineProperty(api, name, { get: fn, enumerable: true });
    const method = (names, fn) => names.forEach((n) => (api[n] = fn));
    /** The number compared by above/below: the value, or its length after .length. */
    const measured = () => number(byLength ? size(actual) : actual);
    const label = () => (byLength ? "to have a length " : "to be ");

    WORDS.forEach((w) => getter(w, () => chain));
    getter("not", () => ((negate = !negate), chain));
    getter("deep", () => ((deep = true), chain));
    getter("true", () => check(actual === true, "to be true"));
    getter("false", () => check(actual === false, "to be false"));
    getter("null", () => check(actual === null, "to be null"));
    getter("undefined", () => check(actual === undefined, "to be undefined"));
    getter("ok", () => check(!!actual, "to be truthy"));
    getter("exist", () => check(actual !== null && actual !== undefined, "to exist"));
    getter("empty", () => check(size(actual) === 0, "to be empty"));

    method(["equal", "equals", "eq"], (v) => check(deep ? equal(actual, v) : actual === v, "to equal " + show(v)));
    method(["eql", "eqls"], (v) => check(equal(actual, v), "to deeply equal " + show(v)));
    method(["a", "an"], (t) => check(typeOf(actual) === String(t).toLowerCase(), "to be of type " + t));
    method(["include", "includes", "contain", "contains"], (v) => {
      let pass;
      if (typeof actual === "string") pass = actual.includes(v);
      else if (Array.isArray(actual)) pass = actual.some((x) => (deep || typeof v === "object" ? equal(x, v) : x === v));
      else if (actual && typeof actual === "object" && v && typeof v === "object")
        pass = Object.keys(v).every((k) => equal(actual[k], v[k]));
      else throw new Error("cannot check what " + show(actual) + " includes");
      return check(pass, "to include " + show(v));
    });
    method(["property"], function (name, value) {
      const has = actual !== null && actual !== undefined && name in Object(actual);
      if (arguments.length > 1) return check(has && equal(actual[name], value), "to have property " + name + " of " + show(value));
      check(has, "to have property " + name);
      return negate ? chain : expect(actual[name]);
    });
    method(["lengthOf"], (n) => check(size(actual) === n, "to have a length of " + n));
    // \`.length(3)\` asserts; \`.length.above(3)\` compares the length.
    getter("length", () => {
      byLength = true;
      const fn = (n) => check(size(actual) === n, "to have a length of " + n);
      for (const k of ["above", "below", "least", "most", "within", "at", "greaterThan", "lessThan"])
        Object.defineProperty(fn, k, { get: () => chain[k] });
      return fn;
    });
    getter("at", () => chain);
    method(["above", "greaterThan", "gt"], (n) => check(measured() > n, label() + "above " + n));
    method(["below", "lessThan", "lt"], (n) => check(measured() < n, label() + "below " + n));
    method(["least", "gte"], (n) => check(measured() >= n, label() + "at least " + n));
    method(["most", "lte"], (n) => check(measured() <= n, label() + "at most " + n));
    method(["within"], (lo, hi) => check(measured() >= lo && measured() <= hi, label() + "within " + lo + " and " + hi));
    method(["match"], (re) => check(re.test(actual), "to match " + String(re)));
    method(["oneOf"], (list) => check(list.some((x) => equal(x, actual)), "to be one of " + show(list)));

    // For curlIO.response.
    method(["status"], (want) => {
      const got = typeof want === "number" ? actual.code : actual.status;
      if ((got === want) === negate)
        throw new Error("expected response status " + (negate ? "not " : "") + "to be " + want + ", got " + actual.code);
      return chain;
    });
    method(["header"], (name) => {
      if (actual.headers.has(name) === negate)
        throw new Error("expected response " + (negate ? "not " : "") + "to have header " + name);
      return chain;
    });
    return chain;
  };
})()`;
