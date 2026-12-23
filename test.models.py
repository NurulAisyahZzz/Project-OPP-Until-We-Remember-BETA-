import unittest
from models import (Character, Colombina, Harleyquin, Party, Clown,
                    LonelyGhost, Suit)

LOOT = [
    {"outcome": "pie", "effect_type": "heal", "value": 30, "weight": 40, "is_good": 1},
    {"outcome": "bomb", "effect_type": "bomb", "value": 15, "weight": 60, "is_good": 0},
]


class FakeClock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


class TestOOP(unittest.TestCase):
    def test_abstraction(self):
        with self.assertRaises(TypeError):
            Character("x", "X", Suit.CLUB, 10, 1)

    def test_encapsulation(self):
        c = Colombina()
        with self.assertRaises(AttributeError):
            c.hp = 999
        c.take_damage(30)
        self.assertEqual(c.hp, 70)
        c.take_damage(9999)
        self.assertEqual(c.hp, 0)

    def test_inheritance_and_polymorphism(self):
        party = Party([Colombina(), Harleyquin()])
        self.assertTrue(all(isinstance(m, Character) for m in party.members))
        results = {m.code: m.use_special(party) for m in party.members}
        self.assertEqual(results["harleyquin"]["effect"], "reveal_hidden")
        self.assertEqual(results["colombina"]["reason"], "nobody_to_revive")

    def test_colombina_revive_and_cooldown(self):
        clock = FakeClock()
        col, har = Colombina(clock=clock), Harleyquin(clock=clock)
        party = Party([col, har])
        har.take_damage(9999)
        self.assertEqual(col.use_special(party)["effect"], "rewind")
        self.assertTrue(har.alive)
        har.take_damage(9999)
        self.assertEqual(col.use_special(party)["reason"], "cooldown")
        clock.t = 31
        self.assertTrue(col.use_special(party)["ok"])

    def test_clown_pity(self):
        import random
        party = Party([Colombina()])
        clown = Clown(LOOT, pity_limit=2, rng=random.Random(1))
        for _ in range(200):
            clown.act(party)
            self.assertLessEqual(clown.bad_streak, 2)
            party.members[0].restore_hp(100)

    def test_enemy(self):
        g = LonelyGhost()
        g.take_damage(15)
        self.assertEqual(g.hp, 25)


if __name__ == "__main__":
    unittest.main(verbosity=2)