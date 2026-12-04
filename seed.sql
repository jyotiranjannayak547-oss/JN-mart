INSERT INTO products (id, name, price) VALUES
  ('mug-set', 'Sunday ceramic mug set', 899),
  ('desk-lamp', 'Little desk lamp', 1799),
  ('bottle', 'Everyday water bottle', 749),
  ('headphones', 'Studio wireless headphones', 2499),
  ('tote', 'Market day tote bag', 599),
  ('coffee-set', 'Slow morning coffee set', 1299),
  ('speaker', 'Pocket Bluetooth speaker', 1599),
  ('throw', 'Soft-knit throw blanket', 1899)
ON CONFLICT (id) DO NOTHING;
