"""Adapters for the guide sidecar's providers (the wiktextract row): Piper as the ``TtsEngine`` row, CMU, Wiktextract and eSpeak as the ``PronunciationSource`` rows. Each adapter wraps
exactly the code ``manuscript_guide.py`` called directly before the ports existed; importing this module (which
``manuscript_guide.py`` does at load time) registers all four, in the offline precedence order ADR 0002 records: CMU (the
existing default), then Wiktextract (broader dictionary coverage than CMU alone), then eSpeak (a letter-to-sound guess for
anything neither dictionary has).

Nothing here imports piper, pronouncing or phonemizer at module level: each adapter's import stays lazy inside the call that
needs it, so loading the sidecar for any other command does not pay their cost. ``WiktextractSource`` never imports anything
beyond the standard library: its data is a plain JSON file the Go asset manager derives at install time, never a
Python package.
"""

from __future__ import annotations

import json
import os
import re
import wave
from pathlib import Path
from typing import Any, NoReturn

from narration_common.ports.pronunciation import BROWSE, PRONOUNCE, SOURCES, Pronunciation, PronunciationDescriptor
from narration_common.ports.tts import ENGINES, TtsDescriptor

# --- pronunciation: CMU and eSpeak -------------------------------------------------------------------------------------------

ARPABET_TO_IPA = {
    "AA": "ɑ",
    "AE": "æ",
    "AH": "ʌ",
    "AO": "ɔ",
    "AW": "aʊ",
    "AY": "aɪ",
    "B": "b",
    "CH": "tʃ",
    "D": "d",
    "DH": "ð",
    "EH": "ɛ",
    "ER": "ɝ",
    "EY": "eɪ",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "IH": "ɪ",
    "IY": "i",
    "JH": "dʒ",
    "K": "k",
    "L": "l",
    "M": "m",
    "N": "n",
    "NG": "ŋ",
    "OW": "oʊ",
    "OY": "ɔɪ",
    "P": "p",
    "R": "r",
    "S": "s",
    "SH": "ʃ",
    "T": "t",
    "TH": "θ",
    "UH": "ʊ",
    "UW": "u",
    "V": "v",
    "W": "w",
    "Y": "j",
    "Z": "z",
    "ZH": "ʒ",
}


def arpabet_to_ipa(phones: str) -> str:
    output: list[str] = []
    for phone in phones.split():
        output.append(ARPABET_TO_IPA.get(re.sub(r"\d", "", phone), phone.lower()))
    return " ".join(output)


class CmuSource:
    """The CMU Pronouncing Dictionary: quick and high-quality for names it already knows, medium confidence."""

    descriptor = PronunciationDescriptor("cmu", "CMU dictionary", modes=(PRONOUNCE,))
    # What the build-time fallback logs when this source fails on a name, before it tries the next one.
    unavailable_log = "CMU pronunciation unavailable"

    def pronounce(self, name: str) -> Pronunciation:
        """Looks each word of a name up in the CMU dictionary and joins their IPA.

        Args:
            name: The name to look up.

        Returns:
            The ``ipa``, ``CMU dictionary`` as ``source`` and ``medium`` ``confidence``.

        Raises:
            ValueError: A word of the name is not in the dictionary.
        """
        import pronouncing

        words = re.findall(r"[A-Za-z]+", name)
        phones = [pronouncing.phones_for_word(word.lower())[0] for word in words if pronouncing.phones_for_word(word.lower())]
        if not (words and len(phones) == len(words)):
            raise ValueError(f'The CMU dictionary has no entry for "{name}".')
        return {"ipa": " ".join(arpabet_to_ipa(phone) for phone in phones), "source": "CMU dictionary", "confidence": "medium"}

    def browser(self) -> NoReturn:
        raise self.descriptor.refuse(BROWSE)


class WiktextractSource:
    """Wiktionary's IPA data, through the Wiktextract project's structured extracts: broader headword and
    variant coverage than the CMU dictionary, still a real dictionary hit rather than eSpeak's letter-to-sound guess, so it
    sits between the two in the offline precedence chain.

    Reads a small derived ``word -> {ipa, audio}`` index the Go asset manager builds at install time from the Wiktextract
    release and keeps in place of the raw multi-gigabyte dump (docs/research/wiktextract-pronunciation-source.md). The
    ``audio`` field (a Wikimedia Commons file name, or an empty string) is for the Go host's Listen on Commons lookup;
    this adapter's ``pronounce`` never touches it.
    """

    descriptor = PronunciationDescriptor("wiktextract", "Wiktionary (via Wiktextract)", modes=(PRONOUNCE,))
    unavailable_log = "Wiktionary pronunciation unavailable"
    # Every displayed answer carries this per the CC BY-SA terms; the full notice is in
    # THIRD-PARTY-NOTICES.txt.
    attribution_label = "Wiktionary (CC BY-SA)"

    def __init__(self) -> None:
        # Set once per process from the sidecar's --wiktextract-index flag; None until the asset is installed.
        self.index_path: str | None = None
        self._cache: dict[str, dict[str, str]] | None = None
        self._cache_path: str | None = None

    def _index(self) -> dict[str, dict[str, str]]:
        if not self.index_path:
            raise ValueError("Wiktionary pronunciations are not installed yet.")
        if self._cache is None or self._cache_path != self.index_path:
            with open(self.index_path, encoding="utf-8") as handle:
                document = json.load(handle)
            self._cache = document.get("words", {})
            self._cache_path = self.index_path
        return self._cache

    def pronounce(self, name: str) -> Pronunciation:
        """Looks each word of a name up in the installed Wiktionary index and joins their IPA.

        Args:
            name: The name to look up.

        Returns:
            The ``ipa``, the attribution label as ``source`` and ``medium`` ``confidence``.

        Raises:
            ValueError: The index is not installed, or a word of the name is not in it.
        """
        index = self._index()
        words = re.findall(r"[A-Za-z']+", name)
        entries = [index[word.lower()] for word in words if word.lower() in index]
        if not (words and len(entries) == len(words)):
            raise ValueError(f'Wiktionary has no entry for "{name}".')
        ipa = " ".join(entry["ipa"] for entry in entries)
        return {"ipa": ipa, "source": self.attribution_label, "confidence": "medium"}

    def browser(self) -> NoReturn:
        raise self.descriptor.refuse(BROWSE)


class EspeakSource:
    """eSpeak NG: a letter-to-sound guess, not a dictionary hit, for a name neither CMU nor Wiktextract has heard of.
    Low confidence, but it can attempt anything."""

    descriptor = PronunciationDescriptor("espeak", "eSpeak NG", modes=(PRONOUNCE,))
    unavailable_log = "eSpeak phonetic fallback unavailable"
    # A generated answer is labelled as a letter-to-sound guess, so a narrator never mistakes it for a dictionary hit.
    # The descriptor's label stays "eSpeak NG" for the explicit source picker; only the generated answer's own label
    # changes.
    guess_label = "Letter-to-sound guess (eSpeak NG)"

    def __init__(self) -> None:
        # Set by pronounce_source() from the sidecar's --espeak-library flag before each call; None uses phonemizer's own.
        self.espeak_library: str | None = None
        self._piper: Any = None

    def _through_phonemizer(self, name: str) -> str:
        from phonemizer import phonemize
        from phonemizer.backend.espeak.wrapper import EspeakWrapper

        EspeakWrapper.set_library(self.espeak_library)
        return phonemize(name, language="en-us", backend="espeak", strip=True, with_stress=True)

    def _through_piper(self, name: str) -> str:
        if self._piper is None:
            data_dir, phonemizer = piper_espeak()
            self._piper = phonemizer(Path(data_dir))
        sentences = self._piper.phonemize("en-us", name)
        return "".join("".join(sentence) for sentence in sentences).strip()

    def pronounce(self, name: str) -> Pronunciation:
        """Guesses the IPA of a name from its spelling.

        An explicit ``--espeak-library`` goes through the ``phonemizer`` package. Without one (every shipped build: the host
        never passes it) Piper's own espeak-ng answers, from the data every build carries (the ``guide:espeak`` self-check), so
        a name the dictionaries lack still gets an IPA guess without a system ``libespeak-ng`` (#232).

        Args:
            name: The name to phonemize.

        Returns:
            The ``ipa``, the guess label as ``source`` and ``low`` ``confidence``.

        Raises:
            ValueError: eSpeak produced no phonemes for the name.
        """
        ipa = self._through_phonemizer(name) if self.espeak_library else self._through_piper(name)
        if not ipa:
            raise ValueError(f'eSpeak produced no pronunciation for "{name}".')
        return {"ipa": ipa, "source": self.guess_label, "confidence": "low"}

    def browser(self) -> NoReturn:
        raise self.descriptor.refuse(BROWSE)


SOURCES.register(CmuSource())
SOURCES.register(WiktextractSource())
SOURCES.register(EspeakSource())


# --- text to speech: Piper ----------------------------------------------------------------------------------------------------


def _piper_import_failed(error: ModuleNotFoundError) -> bool:
    """Whether a failed ``piper_tts`` import is the package itself being absent (piper-tts before 1.9), not one of its own dependencies."""
    return error.name == "piper_tts" or (error.name or "").startswith("piper_tts.")


def piper_espeak() -> tuple[Path, Any]:
    """Piper's espeak-ng data folder and its phonemizer class.

    piper-tts 1.9 renamed its package from ``piper`` to ``piper_tts`` and left ``piper`` as an alias that redirects at run time, which
    PyInstaller cannot follow: a freeze that imports through the alias carries neither package nor onnxruntime (#4300). So the real name
    is imported first, and the old one for piper-tts before 1.9. Both are literal imports, so the freeze finds whichever is installed.
    """
    try:
        from piper_tts.phonemize_espeak import ESPEAK_DATA_DIR, EspeakPhonemizer  # pyright: ignore[reportMissingImports]  # piper-tts 1.9+
    except ModuleNotFoundError as error:
        if not _piper_import_failed(error):
            raise
        from piper.phonemize_espeak import ESPEAK_DATA_DIR, EspeakPhonemizer  # pyright: ignore[reportMissingImports]  # piper-tts before 1.9
    return Path(ESPEAK_DATA_DIR), EspeakPhonemizer


def piper_voice_class() -> Any:
    """Piper's ``PiperVoice``, imported as `piper_espeak` imports the phonemizer."""
    try:
        from piper_tts.voice import PiperVoice  # pyright: ignore[reportMissingImports]  # piper-tts 1.9+
    except ModuleNotFoundError as error:
        if not _piper_import_failed(error):
            raise
        from piper.voice import PiperVoice  # pyright: ignore[reportMissingImports]  # piper-tts before 1.9
    return PiperVoice


def synthesize_to_file(voice: Any, spoken: str, destination: Path) -> None:
    """Synthesizes ``spoken`` and moves the WAV to ``destination`` only once it is complete.

    The host trusts any file at ``destination`` as a cached preview, so a failed run must
    leave nothing there.  Piper initialises espeak lazily inside ``synthesize_wav``, before
    it sets the WAV format; closing a wave writer in that state raises "# channels not
    specified", which would replace the real error.  So the writer is closed by hand and the
    original failure is what gets reported.
    """
    temporary = destination.with_name(f"{destination.name}.{os.getpid()}.part")
    remove_stale_partials(destination, keep=temporary)
    wav_file = wave.open(str(temporary), "wb")  # noqa: SIM115 - a with block would close it mid-error and mask the failure
    try:
        try:
            voice.synthesize_wav(spoken, wav_file)
            frames = wav_file.getnframes()
        except Exception as exc:
            raise ValueError(f'"{spoken}" could not be spoken: {str(exc) or type(exc).__name__}') from exc
        if frames == 0:
            raise ValueError(f'"{spoken}" could not be spoken: the voice produced no audio for it.')
        try:
            wav_file.close()
            os.replace(temporary, destination)
        except OSError as exc:
            raise ValueError(f"The preview could not be saved ({exc}). Close anything that has the file open and try again.") from exc
    except BaseException:
        try:
            wav_file.close()
        except (wave.Error, OSError):
            pass
        temporary.unlink(missing_ok=True)
        raise


def remove_stale_partials(destination: Path, keep: Path) -> None:
    """Deletes ``<name>.<pid>.part`` files that earlier runs left for this output.

    A run the host stopped at its timeout is killed without running any cleanup, and the
    pid in the name means no later run would overwrite its file.  The host serializes
    renders of one output, so no live run owns these.
    """
    for entry in destination.parent.iterdir():
        if entry != keep and entry.name.startswith(destination.name + ".") and entry.name.endswith(".part"):
            entry.unlink(missing_ok=True)


class PiperVoiceAdapter:
    """The port's ``Voice``: wraps a raw Piper voice. ``voice`` stays public so ``load_voice`` can hand it, unwrapped, to
    the free ``synthesize_to_file`` every render already calls."""

    def __init__(self, voice: Any) -> None:
        self.voice = voice

    def synthesize_to_file(self, text: str, destination: Path) -> None:
        synthesize_to_file(self.voice, text, destination)


class PiperEngine:
    """Piper: the one voice engine the narrator's Settings page has ever offered."""

    descriptor = TtsDescriptor("piper", "Piper", asset_kind="tts")

    def load(self, voice_path: str) -> PiperVoiceAdapter:
        return PiperVoiceAdapter(piper_voice_class().load(voice_path))


ENGINES.register(PiperEngine())


def load_voice(model_path: str) -> Any:
    """Loads a Piper voice through the TTS registry: the raw object ``synthesize_to_file`` speaks through.
    Piper is imported lazily inside ``PiperEngine.load``: only ``render-audio`` and the self-check need it, and importing
    it costs about a quarter of a second, which every other command (each Save, lock, rescan) would pay."""
    return ENGINES.lookup("piper").load(model_path).voice
