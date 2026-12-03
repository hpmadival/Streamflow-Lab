# Streamflow Lab

**Bring your flow data, get every analysis.**

Streamflow Lab is a free browser app for hydrology students and researchers. You upload a file of daily streamflow, and the app walks you through eleven steps, from checking the data to downloading a full Excel report and print-quality charts.

Everything runs inside your browser. Your data is never uploaded to a server, and the app never goes to sleep.

## What it does

1. **Load your data.** Upload a CSV, text or Excel file with a date and a flow column, plus rainfall if you have it. Dates can be in one column or in separate Year, Month and Day columns. Title lines at the top, such as those in CWC or India-WRIS downloads, are skipped automatically.
2. **Check data quality.** Finds gaps, negative values, flat runs and spikes, and draws a month-by-month data availability map. If there are gaps, it links to [Hydro Gap Fill](https://hpmadival.github.io/Hydro-Gap-Fill/).
3. **Look at the data.** Hydrograph with rainfall, a flow calendar heat map, monthly flow box plots and annual mean flow.
4. **Flow duration curve.** FDC with Q1 to Q99, the FDC slope, and a comparison of two periods.
5. **Baseflow.** Lyne–Hollick, Eckhardt and UKIH filters, plus the baseflow index for the whole record and for each year.
6. **Recession.** −dQ/dt against Q (Brutsaert–Nieber), a master recession curve built by the matching-strip method, and the recession constant.
7. **Floods.** Annual maximum series fitted with Gumbel, GEV, Log-Pearson Type III and Log-normal, with return-period floods, 95% bootstrap confidence bands and Kolmogorov–Smirnov goodness of fit.
8. **Low flows and droughts.** 7Q2, 7Q10 and 7Q20 (or 1, 14 and 30-day versions), plus drought events by the threshold level method, with duration and deficit volume.
9. **Signatures.** CAMELS-style hydrological signatures with a plain-English meaning for each one.
10. **Trends.** Mann–Kendall test, Sen's slope and the Pettitt change-point test for annual and seasonal flows (IMD seasons).
11. **Download results.** An Excel workbook with every result, a CSV of daily data with baseflow added, and all charts as PNG files in one zip.

By default the app uses the Indian water year (June to May), which you can change.

## How to put it on GitHub Pages

1. Create a new public repository called `Streamflow-Lab` on GitHub.
2. Upload every file and folder from this folder to it: `index.html`, `css`, `js`, `README.md`, `LICENSE` and `.nojekyll`.
3. In the repository, open **Settings → Pages**. Under **Source**, choose **Deploy from a branch**, then pick the `main` branch and the `/ (root)` folder. Save.
4. After a minute or two, the app is live at `https://hpmadival.github.io/Streamflow-Lab/`.

There is no build step. To try it on your own computer, open a terminal in this folder, run `python -m http.server`, then open `http://localhost:8000`.

## Files

| File | What it holds |
|---|---|
| `index.html` | The page frame and the links to the chart and spreadsheet libraries |
| `css/style.css` | The look of the app |
| `js/stats.js` | All the hydrology calculations, with no page code, so each method can be checked on its own |
| `js/app.js` | The steps, charts, tables and downloads |

The libraries load from public CDNs: Plotly.js 2.35.2 for charts, SheetJS 0.20.3 for Excel files and JSZip 3.10.1 for the chart zip.

## Methods and references

- Addor, N. et al. (2018). Selection of hydrological signatures for large-sample hydrology. *Water Resources Research.*
- Brutsaert, W. and Nieber, J. L. (1977). Regionalized drought flow hydrographs from a mature glaciated plateau. *Water Resources Research.*
- Eckhardt, K. (2005). How to construct recursive digital filters for baseflow separation. *Hydrological Processes.*
- Hosking, J. R. M. and Wallis, J. R. (1997). *Regional Frequency Analysis: An Approach Based on L-Moments.* Cambridge University Press.
- Institute of Hydrology (1980). *Low Flow Studies.* Wallingford, UK.
- Ladson, A. R. et al. (2013). A standard approach to baseflow separation using the Lyne and Hollick filter. *Australasian Journal of Water Resources.*
- Sankarasubramanian, A. et al. (2001). Climate elasticity of streamflow in the United States. *Water Resources Research.*
- Sawicz, K. et al. (2011). Catchment classification: empirical analysis of hydrologic similarity based on catchment function in the eastern USA. *Hydrology and Earth System Sciences.*
- Van Loon, A. F. (2015). Hydrological drought explained. *WIREs Water.*

## Limits

- The app needs daily data. Flood results are for daily mean flows, which are lower than instantaneous peaks.
- Flood and low-flow estimates need about 20 or more usable years to be reliable.
- Check every result against a plot of your data before using it in a report.

## Licence

MIT. Made by Harshit Prakash Madival.
