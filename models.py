"""Model OOP untuk game "Until We Remember"

Empat pilar OOP yang dipakai:
- Abstraction   : Character, Support, Enemy adalah kelas abstrak (ABC).
- Encapsulation : HP, cooldown, slot party, dan pity counter bersifat privat.
- Inheritance   : Colombina/Harleyquin mewarisi Character, Clown mewarisi Support.
- Polymorphism  : special_skill() dipanggil sama, hasilnya beda per karakter.
"""
import random
import time
from abc import ABC, abstractmethod
from enum import Enum

# -------------------------------------------------------------------- Enum
class Suit(Enum):
    SPADE = "♠"
    HEART = "♥"
    DIAMOND = "♦"
    CLUB = "♣"


class Cooldown:
    """Timer cooldown. Dibuat berbasis waktu nyata supaya server tidak perlu tick."""

    def __init__(self, duration, clock=time.monotonic):
        self.__duration = duration
        self.__clock = clock
        self.__ready_at = 0.0

    def start(self):
        self.__ready_at = self.__clock() + self.__duration

    @property
    def remaining(self):
        return max(0.0, self.__ready_at - self.__clock())

    @property
    def ready(self):
        return self.remaining == 0.0


# ---------------------------------------------------------------- Character
class Character(ABC):
    def __init__(self, code, name, suit, max_hp, special_cooldown,
                 clock=time.monotonic):
        self.code = code
        self.name = name
        self.suit = suit
        self.__max_hp = max_hp          # privat (encapsulation)
        self.__hp = max_hp
        self.__special_cd = Cooldown(special_cooldown, clock)

    # --- akses terkontrol ke data privat
    @property
    def hp(self):
        return self.__hp

    @property
    def max_hp(self):
        return self.__max_hp

    @property
    def alive(self):
        return self.__hp > 0

    @property
    def special_remaining(self):
        return self.__special_cd.remaining

    def take_damage(self, amount):
        if amount < 0:
            raise ValueError("damage tidak boleh negatif")
        self.__hp = max(0, self.__hp - amount)
        return self.__hp

    def heal(self, amount):
        """Heal biasa tidak bisa menghidupkan karakter yang sudah KO."""
        if not self.alive or amount < 0:
            return 0
        before = self.__hp
        self.__hp = min(self.__max_hp, self.__hp + amount)
        return self.__hp - before

    def revive(self, hp_ratio=0.5):
        if self.alive:
            return False
        self.__hp = max(1, int(self.__max_hp * hp_ratio))
        return True

    def restore_hp(self, value):
        """Dipakai saat load/sinkronisasi dari client, nilainya dijaga 0..max."""
        self.__hp = max(0, min(self.__max_hp, int(value)))

    # --- template method: aturan umum skill ada di sini
    def use_special(self, party):
        if not self.alive:
            return {"ok": False, "reason": "caster_dead"}
        if not self.__special_cd.ready:
            return {"ok": False, "reason": "cooldown",
                    "remaining": round(self.__special_cd.remaining, 1)}
        result = self.special_skill(party)          # <- polymorphism
        if result.get("ok"):
            self.__special_cd.start()
        return result

    # --- bagian yang WAJIB ditulis tiap karakter (abstraction)
    @abstractmethod
    def basic_attack(self):
        ...

    @abstractmethod
    def special_skill(self, party):
        ...

    def to_dict(self):
        return {"code": self.code, "name": self.name, "suit": self.suit.name,
                "hp": self.hp, "max_hp": self.max_hp}


class Colombina(Character):
    def __init__(self, max_hp=100, special_cooldown=30, clock=time.monotonic):
        super().__init__("colombina", "Colombina", Suit.SPADE,
                         max_hp, special_cooldown, clock)

    def basic_attack(self):
        return {"type": "melee", "damage": 12, "weapon": "spear"}

    def special_skill(self, party):
        """Memutar waktu: menghidupkan satu rekan yang KO."""
        fallen = [m for m in party.members if not m.alive]
        if not fallen:
            return {"ok": False, "reason": "nobody_to_revive"}
        fallen[0].revive(0.5)
        return {"ok": True, "effect": "rewind", "target": fallen[0].code}


class Harleyquin(Character):
    def __init__(self, max_hp=90, special_cooldown=20, clock=time.monotonic):
        super().__init__("harleyquin", "Harleyquin", Suit.DIAMOND,
                         max_hp, special_cooldown, clock)

    def basic_attack(self):
        return {"type": "ranged", "damage": 9, "weapon": "revolver"}

    def special_skill(self, party):
        """Penglihatan tembus: menampakkan platform tersembunyi."""
        return {"ok": True, "effect": "reveal_hidden", "seconds": 8}


CHARACTER_CLASSES = {"colombina": Colombina, "harleyquin": Harleyquin}


# -------------------------------------------------------------------- Party
class Party:
    MAX_SLOTS = 3

    def __init__(self, members):
        if not 1 <= len(members) <= self.MAX_SLOTS:
            raise ValueError("party harus berisi 1 sampai 3 karakter")
        self.__members = list(members)
        self.__active = 0

    @property
    def members(self):
        return tuple(self.__members)

    @property
    def active(self):
        return self.__members[self.__active]

    def switch(self, index):
        if not 0 <= index < len(self.__members):
            return False
        if not self.__members[index].alive:
            return False
        self.__active = index
        return True

    def get(self, code):
        return next((m for m in self.__members if m.code == code), None)


# ------------------------------------------------------------------ Support
class Support(ABC):
    def __init__(self, name):
        self.name = name

    @abstractmethod
    def act(self, party):
        ...


class Clown(Support):
    """Gacha berbasis keberuntungan (bukan uang), dengan pity counter."""

    def __init__(self, loot_table, pity_limit=2, bad_streak=0, rng=None):
        super().__init__("Clown")
        self.__table = [dict(r) for r in loot_table]   # baris dari tabel MySQL
        self.__pity_limit = pity_limit
        self.__bad_streak = bad_streak
        self.__rng = rng or random.Random()

    @property
    def bad_streak(self):
        return self.__bad_streak

    def __draw(self):
        pool = self.__table
        if self.__bad_streak >= self.__pity_limit:     # pity: pasti hasil bagus
            pool = [r for r in pool if r["is_good"]]
        weights = [r["weight"] for r in pool]
        return self.__rng.choices(pool, weights=weights, k=1)[0]

    def act(self, party):
        row = self.__draw()
        good = bool(row["is_good"])
        self.__bad_streak = 0 if good else self.__bad_streak + 1
        effect, value = row["effect_type"], int(row["value"])
        result = {"ok": True, "outcome": row["outcome"], "effect": effect,
                  "value": value, "good": good}
        if effect == "heal":
            result["healed"] = party.active.heal(value)
        elif effect == "bomb":                          # friendly fire
            for m in party.members:
                m.take_damage(value)
        elif effect == "buff":
            result["buff"] = {"stat": "attack", "value": value, "seconds": 10}
        return result


# -------------------------------------------------------------------- Enemy
class Enemy(ABC):
    def __init__(self, name, max_hp):
        self.name = name
        self._hp = max_hp

    @property
    def hp(self):
        return self._hp

    def take_damage(self, amount):
        self._hp = max(0, self._hp - amount)
        return self._hp

    @abstractmethod
    def attack_pattern(self):
        ...


class LonelyGhost(Enemy):
    def __init__(self):
        super().__init__("Lonely Ghost", 40)

    def attack_pattern(self):
        return {"move": "drift_toward_player", "damage": 6}