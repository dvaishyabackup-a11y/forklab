-- Seed a default local dev user and a curated Indian + Global staple ingredient library
-- Values based on IFCT 2017 (Indian Food Composition Tables) & USDA FoodData Central.

INSERT INTO users (id, email, display_name, daily_kcal_target, protein_target_g, carbs_target_g, fat_target_g)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'chef@forklab.local',
    'Home Chef',
    2100,
    145,
    220,
    65
)
ON CONFLICT (email) DO NOTHING;

INSERT INTO ingredients (
    name, category, aliases,
    kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g,
    price_per_kg_inr, unit_grams, source
) VALUES
    -- Proteins
    ('Paneer (Full Fat)', 'protein', ARRAY['paneer', 'cottage cheese', 'malai paneer'],
     265, 18.3, 1.2, 20.8, 0, 440, '{"cup": 150, "katori": 100, "cube": 15}'::jsonb, 'IFCT'),
    ('Low-Fat Paneer', 'protein', ARRAY['low fat paneer', 'high protein paneer', 'skimmed paneer'],
     175, 22.0, 2.5, 8.5, 0, 520, '{"cup": 150, "katori": 100, "cube": 15}'::jsonb, 'IFCT'),
    ('Chicken Breast (Raw)', 'protein', ARRAY['chicken breast', 'boneless chicken'],
     120, 22.5, 0, 2.6, 0, 320, '{"piece": 180, "fillet": 180}'::jsonb, 'USDA'),
    ('Chicken Thigh (Boneless, Raw)', 'protein', ARRAY['chicken thigh'],
     145, 19.5, 0, 7.2, 0, 300, '{"piece": 120}'::jsonb, 'USDA'),
    ('Whole Egg', 'protein', ARRAY['egg', 'eggs', 'anda'],
     143, 12.6, 0.7, 9.5, 0, 150, '{"piece": 50, "egg": 50, "large": 50}'::jsonb, 'USDA'),
    ('Egg White', 'protein', ARRAY['egg whites'],
     52, 10.9, 0.7, 0.2, 0, 200, '{"piece": 33, "egg": 33}'::jsonb, 'USDA'),
    ('Soya Chunks (Dry)', 'protein', ARRAY['soya', 'soy chunks', 'nutrela'],
     345, 52.0, 33.0, 0.5, 13.0, 180, '{"cup": 50, "katori": 35}'::jsonb, 'IFCT'),
    ('Firm Tofu', 'protein', ARRAY['tofu', 'soya paneer'],
     144, 15.8, 2.8, 8.7, 2.3, 360, '{"cup": 150, "cube": 15}'::jsonb, 'USDA'),
    ('Whey Protein Isolate', 'protein', ARRAY['whey', 'protein powder', 'whey protein'],
     370, 82.0, 4.0, 2.0, 0, 2800, '{"scoop": 30, "tbsp": 10}'::jsonb, 'USDA'),

    -- Dairy
    ('Curd / Dahi (Whole Milk)', 'dairy', ARRAY['dahi', 'curd', 'yogurt', 'plain yogurt'],
     61, 3.5, 4.7, 3.3, 0, 90, '{"katori": 150, "cup": 240, "tbsp": 15}'::jsonb, 'IFCT'),
    ('Hung Curd / Greek Yogurt', 'dairy', ARRAY['hung curd', 'greek yogurt', 'chakka dahi'],
     97, 9.5, 3.6, 5.0, 0, 260, '{"katori": 140, "cup": 230, "tbsp": 15}'::jsonb, 'IFCT'),
    ('Heavy Cream / Fresh Cream', 'dairy', ARRAY['fresh cream', 'amul cream', 'heavy cream', 'malai'],
     250, 2.1, 3.2, 25.0, 0, 280, '{"tbsp": 15, "cup": 240, "katori": 150}'::jsonb, 'IFCT'),
    ('Whole Milk', 'dairy', ARRAY['milk', 'doodh', 'full cream milk'],
     66, 3.3, 4.8, 3.8, 0, 68, '{"cup": 240, "glass": 250, "ml": 1, "tbsp": 15}'::jsonb, 'IFCT'),
    ('Cheddar / Mozzarella Cheese', 'dairy', ARRAY['cheese', 'mozzarella', 'cheddar'],
     320, 23.0, 2.2, 24.5, 0, 620, '{"slice": 20, "cube": 25, "tbsp": 10, "cup": 115}'::jsonb, 'USDA'),

    -- Grains & Pulses
    ('Basmati Rice (Raw)', 'grain', ARRAY['rice', 'basmati', 'chawal'],
     356, 7.5, 78.2, 0.6, 1.3, 130, '{"cup": 185, "katori": 120, "tbsp": 12}'::jsonb, 'IFCT'),
    ('Whole Wheat Flour (Atta)', 'grain', ARRAY['atta', 'wheat flour', 'gehun atta'],
     340, 11.8, 69.5, 1.7, 11.2, 55, '{"cup": 120, "katori": 85, "tbsp": 8}'::jsonb, 'IFCT'),
    ('Rolled Oats', 'grain', ARRAY['oats', 'oatmeal'],
     379, 13.2, 67.7, 6.5, 10.1, 190, '{"cup": 85, "katori": 60, "tbsp": 6}'::jsonb, 'USDA'),
    ('Besan (Chickpea Flour)', 'grain', ARRAY['besan', 'gram flour', 'chickpea flour'],
     387, 22.4, 57.8, 6.7, 10.8, 120, '{"cup": 100, "katori": 75, "tbsp": 8}'::jsonb, 'IFCT'),
    ('Toor Dal (Raw)', 'pulse', ARRAY['toor dal', 'arhar dal', 'pigeon pea'],
     335, 22.3, 57.6, 1.7, 9.1, 170, '{"cup": 190, "katori": 130, "tbsp": 12}'::jsonb, 'IFCT'),
    ('Yellow Moong Dal (Raw)', 'pulse', ARRAY['moong dal', 'mung dal'],
     348, 24.0, 59.9, 1.2, 8.2, 145, '{"cup": 190, "katori": 130, "tbsp": 12}'::jsonb, 'IFCT'),
    ('Kabuli Chana / Chickpeas (Raw)', 'pulse', ARRAY['chana', 'chickpeas', 'chole'],
     364, 19.3, 60.6, 6.0, 17.4, 150, '{"cup": 180, "katori": 125}'::jsonb, 'IFCT'),
    ('Dry Pasta (Durum Wheat)', 'grain', ARRAY['pasta', 'penne', 'spaghetti'],
     371, 13.0, 74.7, 1.5, 3.2, 220, '{"cup": 100}'::jsonb, 'USDA'),

    -- Fats & Oils
    ('Desi Ghee', 'fat', ARRAY['ghee', 'clarified butter'],
     900, 0, 0, 100.0, 0, 680, '{"tbsp": 14, "tsp": 4.7, "ml": 0.91}'::jsonb, 'IFCT'),
    ('Salted Butter', 'fat', ARRAY['butter', 'makkhan'],
     717, 0.9, 0.1, 81.1, 0, 560, '{"tbsp": 14, "tsp": 4.7, "cube": 10}'::jsonb, 'USDA'),
    ('Extra Virgin Olive Oil', 'fat', ARRAY['olive oil', 'oil', 'cooking oil'],
     884, 0, 0, 100.0, 0, 950, '{"tbsp": 13.5, "tsp": 4.5, "ml": 0.91}'::jsonb, 'USDA'),
    ('Roasted Peanuts', 'fat', ARRAY['peanuts', 'moongfali', 'groundnut'],
     585, 23.7, 21.5, 49.7, 8.0, 180, '{"tbsp": 10, "cup": 145, "katori": 95}'::jsonb, 'IFCT'),

    -- Aromatics & Vegetables
    ('Onion (Raw)', 'vegetable', ARRAY['onion', 'pyaaz', 'red onion'],
     40, 1.1, 9.3, 0.1, 1.7, 45, '{"piece": 110, "medium": 110, "small": 70, "large": 150, "cup": 160}'::jsonb, 'IFCT'),
    ('Tomato (Raw)', 'vegetable', ARRAY['tomato', 'tamatar'],
     18, 0.9, 3.9, 0.2, 1.2, 40, '{"piece": 100, "medium": 100, "small": 65, "large": 150, "cup": 180}'::jsonb, 'IFCT'),
    ('Garlic', 'aromatic', ARRAY['garlic', 'lahsun', 'garlic clove'],
     149, 6.4, 33.1, 0.5, 2.1, 240, '{"clove": 4, "piece": 4, "tbsp": 9, "tsp": 3}'::jsonb, 'IFCT'),
    ('Ginger', 'aromatic', ARRAY['ginger', 'adrak'],
     80, 1.8, 17.8, 0.8, 2.0, 160, '{"inch": 12, "tbsp": 8, "tsp": 3}'::jsonb, 'IFCT'),
    ('Spinach (Palak)', 'vegetable', ARRAY['palak', 'spinach'],
     23, 2.9, 3.6, 0.4, 2.2, 60, '{"cup": 30, "bunch": 250}'::jsonb, 'IFCT'),
    ('Capsicum / Bell Pepper', 'vegetable', ARRAY['capsicum', 'shimla mirch', 'bell pepper'],
     26, 1.0, 6.0, 0.3, 2.1, 80, '{"piece": 120, "medium": 120, "cup": 150}'::jsonb, 'IFCT'),
    ('Potato', 'vegetable', ARRAY['potato', 'aloo'],
     77, 2.0, 17.5, 0.1, 2.2, 35, '{"piece": 150, "medium": 150, "cup": 150}'::jsonb, 'IFCT'),

    -- Condiments & Sweeteners
    ('Soy Sauce', 'condiment', ARRAY['soya sauce', 'dark soy sauce', 'light soy sauce'],
     53, 8.1, 4.9, 0.6, 0.8, 320, '{"tbsp": 16, "tsp": 5.3, "ml": 1.08}'::jsonb, 'USDA'),
    ('Honey', 'sweetener', ARRAY['shahad', 'raw honey'],
     304, 0.3, 82.4, 0, 0.2, 450, '{"tbsp": 21, "tsp": 7}'::jsonb, 'USDA'),
    ('Jaggery (Gud)', 'sweetener', ARRAY['gud', 'gur', 'jaggery'],
     383, 0.4, 95.0, 0.1, 0, 110, '{"tbsp": 12, "tsp": 4}'::jsonb, 'IFCT')
ON CONFLICT (name) DO NOTHING;
