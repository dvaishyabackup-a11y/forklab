-- ForkLab everyday grab-and-go direct foods (fruits, Indian staples, nuts, dairy, drinks)
-- Idempotent ON CONFLICT (name) DO NOTHING so re-running never duplicates rows.

INSERT INTO ingredients (name, category, aliases, kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g, price_per_kg_inr, unit_grams, source)
VALUES
  -- Fruits
  ('Banana', 'Fruit', ARRAY['kela', 'robusta banana', 'yelakki banana'], 89, 1.1, 22.8, 0.3, 2.6, 70, '{"piece": 118, "cup": 150}'::jsonb, 'USDA'),
  ('Apple', 'Fruit', ARRAY['seb', 'red apple', 'green apple'], 52, 0.3, 13.8, 0.2, 2.4, 180, '{"piece": 180, "cup": 125}'::jsonb, 'USDA'),
  ('Mango', 'Fruit', ARRAY['aam', 'alphonso mango'], 60, 0.8, 15.0, 0.4, 1.6, 150, '{"piece": 200, "cup": 165, "katori": 120}'::jsonb, 'IFCT'),
  ('Papaya', 'Fruit', ARRAY['papita'], 43, 0.5, 10.8, 0.3, 1.7, 60, '{"cup": 145, "katori": 110}'::jsonb, 'IFCT'),
  ('Watermelon', 'Fruit', ARRAY['tarbooz'], 30, 0.6, 7.6, 0.2, 0.4, 40, '{"cup": 152, "katori": 120}'::jsonb, 'USDA'),
  ('Orange', 'Fruit', ARRAY['santra', 'mosambi'], 47, 0.9, 11.8, 0.1, 2.4, 110, '{"piece": 130}'::jsonb, 'USDA'),
  ('Pomegranate', 'Fruit', ARRAY['anaar', 'anar'], 83, 1.7, 18.7, 1.2, 4.0, 200, '{"katori": 90, "cup": 174, "piece": 150}'::jsonb, 'IFCT'),
  ('Grapes', 'Fruit', ARRAY['angoor'], 69, 0.7, 18.1, 0.2, 0.9, 120, '{"cup": 150, "katori": 100}'::jsonb, 'USDA'),
  ('Guava', 'Fruit', ARRAY['amrood', 'peru'], 68, 2.6, 14.3, 1.0, 5.4, 90, '{"piece": 100}'::jsonb, 'IFCT'),
  ('Strawberries', 'Fruit', ARRAY['strawberry'], 32, 0.7, 7.7, 0.3, 2.0, 350, '{"cup": 150, "piece": 15}'::jsonb, 'USDA'),
  ('Kiwi', 'Fruit', ARRAY['kiwifruit'], 61, 1.1, 14.7, 0.5, 3.0, 400, '{"piece": 75}'::jsonb, 'USDA'),
  ('Dates (Medjool / Khajoor)', 'Fruit', ARRAY['khajoor', 'date', 'dates'], 277, 1.8, 75.0, 0.2, 6.7, 450, '{"piece": 24}'::jsonb, 'USDA'),

  -- Indian Everyday Staples (Cooked / Ready to eat)
  ('Whole Wheat Roti / Chapati', 'Staple', ARRAY['roti', 'chapati', 'phulka', 'fulka'], 297, 9.8, 56.0, 3.7, 8.0, 80, '{"piece": 35}'::jsonb, 'IFCT'),
  ('Steamed White Rice (Cooked)', 'Staple', ARRAY['cooked rice', 'chawal', 'boiled rice', 'steamed rice'], 130, 2.7, 28.2, 0.3, 0.4, 70, '{"katori": 130, "cup": 160}'::jsonb, 'USDA'),
  ('Brown Rice (Cooked)', 'Staple', ARRAY['cooked brown rice'], 112, 2.6, 23.5, 0.9, 1.8, 120, '{"katori": 130, "cup": 160}'::jsonb, 'USDA'),
  ('Yellow Dal Tadka (Cooked)', 'Staple', ARRAY['dal', 'toor dal cooked', 'moong dal cooked', 'daal'], 108, 6.1, 15.2, 2.6, 3.5, 110, '{"katori": 150, "cup": 200}'::jsonb, 'IFCT'),
  ('Idli', 'Staple', ARRAY['steamed idli', 'rice idli'], 146, 4.0, 30.0, 0.5, 1.2, 90, '{"piece": 40}'::jsonb, 'IFCT'),
  ('Plain Dosa', 'Staple', ARRAY['dosa', 'sada dosa'], 185, 4.5, 32.0, 4.2, 1.4, 110, '{"piece": 90}'::jsonb, 'IFCT'),
  ('Kanda Poha (Cooked)', 'Staple', ARRAY['poha', 'flattened rice cooked'], 135, 2.8, 23.0, 3.5, 1.8, 80, '{"katori": 120, "cup": 150}'::jsonb, 'IFCT'),
  ('Vegetable Upma (Cooked)', 'Staple', ARRAY['upma', 'rava upma'], 142, 3.6, 22.0, 4.4, 2.0, 80, '{"katori": 130, "cup": 160}'::jsonb, 'IFCT'),
  ('Dal Khichdi (Cooked)', 'Staple', ARRAY['khichdi', 'moong dal khichdi'], 124, 4.8, 19.5, 2.8, 2.2, 100, '{"katori": 150, "cup": 200}'::jsonb, 'IFCT'),
  ('Whole Wheat Bread Slice', 'Staple', ARRAY['brown bread', 'atta bread', 'toast', 'bread slice'], 247, 12.5, 41.3, 3.4, 6.8, 120, '{"piece": 30, "slice": 30}'::jsonb, 'USDA'),

  -- Direct Protein, Dairy & Breakfast
  ('Boiled Egg (Whole)', 'Protein', ARRAY['boiled egg', 'hard boiled egg', 'anda'], 155, 12.6, 1.1, 10.6, 0, 140, '{"piece": 50}'::jsonb, 'USDA'),
  ('Egg White (Boiled)', 'Protein', ARRAY['egg white', 'egg whites'], 52, 10.9, 0.7, 0.2, 0, 180, '{"piece": 33}'::jsonb, 'USDA'),
  ('Plain Omelette (2 Eggs)', 'Protein', ARRAY['omelette', 'omlette', 'egg omelette'], 154, 11.0, 1.0, 11.8, 0, 180, '{"serving": 120, "piece": 120}'::jsonb, 'USDA'),
  ('Toned Milk', 'Dairy', ARRAY['milk', 'doodh', 'low fat milk'], 58, 3.1, 4.7, 3.0, 0, 62, '{"glass": 240, "cup": 240}'::jsonb, 'IFCT'),
  ('Curd / Plain Dahi', 'Dairy', ARRAY['dahi', 'curd', 'yogurt', 'plain yogurt'], 61, 3.5, 4.7, 3.3, 0, 85, '{"katori": 100, "cup": 170, "tbsp": 15}'::jsonb, 'IFCT'),
  ('Roasted Chana (Bengal Gram)', 'Snacks', ARRAY['roasted chana', 'bhuna chana', 'chana'], 369, 20.5, 58.0, 5.2, 12.0, 180, '{"katori": 40, "handful": 30, "tbsp": 12}'::jsonb, 'IFCT'),
  ('Sprouted Moong', 'Protein', ARRAY['moong sprouts', 'sprouts', 'green gram sprouts'], 105, 8.2, 17.5, 0.5, 4.5, 150, '{"katori": 100, "cup": 130}'::jsonb, 'IFCT'),
  ('Soya Chunks (Boiled)', 'Protein', ARRAY['cooked soya chunks', 'nutrela boiled'], 115, 17.5, 11.0, 0.2, 4.3, 160, '{"katori": 100, "cup": 130}'::jsonb, 'IFCT'),
  ('Makhana (Roasted Fox Nuts)', 'Snacks', ARRAY['makhana', 'fox nuts', 'lotus seeds'], 347, 9.7, 76.9, 0.1, 14.5, 800, '{"katori": 20, "cup": 25, "handful": 15}'::jsonb, 'IFCT'),

  -- Nuts, Seeds & Spreads
  ('Almonds (Badam)', 'Snacks', ARRAY['badam', 'almond', 'soaked almonds'], 579, 21.2, 21.6, 49.9, 12.5, 850, '{"piece": 1.2, "handful": 28, "tbsp": 10}'::jsonb, 'USDA'),
  ('Walnuts (Akhrot)', 'Snacks', ARRAY['akhrot', 'walnut'], 654, 15.2, 13.7, 65.2, 6.7, 1100, '{"piece": 5, "handful": 28}'::jsonb, 'USDA'),
  ('Roasted Peanuts (Moongfali)', 'Snacks', ARRAY['peanuts', 'moongfali', 'singdana', 'groundnut'], 585, 23.7, 21.5, 49.7, 8.0, 180, '{"handful": 30, "tbsp": 10, "katori": 45}'::jsonb, 'IFCT'),
  ('Chia Seeds', 'Snacks', ARRAY['chia', 'sabja'], 486, 16.5, 42.1, 30.7, 34.4, 650, '{"tbsp": 12, "tsp": 4}'::jsonb, 'USDA'),
  ('Peanut Butter (Unsweetened)', 'Snacks', ARRAY['peanut butter', 'pb'], 598, 25.0, 20.0, 50.0, 6.0, 420, '{"tbsp": 16, "tsp": 5}'::jsonb, 'USDA'),
  ('Dark Chocolate (70%)', 'Snacks', ARRAY['dark chocolate', 'chocolate'], 598, 7.8, 45.9, 42.6, 10.9, 1200, '{"piece": 10}'::jsonb, 'USDA'),

  -- Everyday Drinks
  ('Milk Tea / Masala Chai (1 Cup)', 'Drink', ARRAY['chai', 'tea', 'masala chai', 'milk tea'], 45, 1.5, 6.5, 1.4, 0, 50, '{"cup": 150}'::jsonb, 'IFCT'),
  ('Milk Coffee / Filter Coffee', 'Drink', ARRAY['coffee', 'filter coffee', 'latte'], 52, 2.1, 6.8, 1.8, 0, 80, '{"cup": 180}'::jsonb, 'IFCT'),
  ('Black Coffee (Unsweetened)', 'Drink', ARRAY['americano', 'espresso', 'black coffee'], 2, 0.1, 0.0, 0.0, 0, 40, '{"cup": 200}'::jsonb, 'USDA'),
  ('Tender Coconut Water', 'Drink', ARRAY['coconut water', 'nariyal pani'], 19, 0.7, 3.7, 0.2, 1.1, 60, '{"glass": 240, "cup": 240}'::jsonb, 'IFCT'),
  ('Buttermilk / Chaas (Plain)', 'Drink', ARRAY['chaas', 'mattha', 'buttermilk', 'lassi salted'], 25, 1.4, 2.2, 1.1, 0, 40, '{"glass": 240, "cup": 240}'::jsonb, 'IFCT')
ON CONFLICT (name) DO NOTHING;
