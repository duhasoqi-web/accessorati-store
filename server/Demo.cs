static class Demo {
 public static object Catalog => new {
  mode = "setup",
  settings = new { accepting_orders = false, shipping_fee = 0, contact_phone = "", delivery_note = "" },
  categories = new[] { new { id = "demo-cups", name = "أكواب", image_url = "/art/zena-logo.png" } },
  products = new[] { new { id = "demo-zena-cup", name = "كوب زينة", category_id = "demo-cups",
   description = "معاينة لشكل بطاقة الكوب وتنسيق السعر والخصم.", price = 8900, original_price = 11900,
   stock = 1, image_url = "/art/zena-logo.png", active = true, is_demo = true } }
 };
}
