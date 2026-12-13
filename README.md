# Nabu mid-December

Nabu helps language learners read a passage, explore an unfamiliar word, practise it, and return to the same place in the text.

[Open Nabu](https://hasan1s7.github.io/nabu-mid-december/) · [Open the passage reader](https://hasan1s7.github.io/nabu-mid-december/reader/)

## Read and practise

From Nabu, choose **Reader**, then **Library → Read and practise**, choose a language and open a passage. Select a word to see its meaning and start a question. **Back to text** returns to the selected occurrence. Practice history on this device distinguishes a first response, a hint and a retry.

The reader supports Arabic, Chinese, English, French, German, Italian, Japanese, Korean, Portuguese, Russian, Spanish and Turkish. The hosted edition runs in your browser. Use the same browser and site address to retain your local history.

## Run the complete application locally

Download and extract the source, or clone this repository. With Python 3.11 or newer installed, run:

```sh
python scripts/verify_public_release.py --prepare
python start_local.py
```

The launcher installs the required Python packages on first use and reports the local address. The offline dictionary is a separate, optional download of approximately 3.2 GiB. To install the published dictionary and verify its checksums, run:

```sh
python tools/download_lexama_dictionary.py
```

To verify the public source receipt, run `python scripts/verify_public_release.py`. The receipt contains an aggregate checksum for the release source.
