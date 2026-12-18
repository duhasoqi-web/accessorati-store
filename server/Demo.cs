static class Demo {
 public static object Catalog => new {
  mode = "setup",
  settings = new { accepting_orders = false, shipping_fee = 0, contact_phone = "", delivery_note = "" },
  categories = Array.Empty<object>(),
  products = Array.Empty<object>()
 };
}
