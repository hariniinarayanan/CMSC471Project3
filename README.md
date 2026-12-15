# Can a Country Beat Inflation Without Putting People Out of Work?

An interactive explainer (CMSC471 Project 3) built with D3.js v7. It tests the textbook claim that cutting
inflation must cost jobs, using real U.S. and international data plus a simple expectations model.

**Live demo:** [https://hariniinarayanan.github.io/CMSC471Project3/](https://hariniinarayanan.github.io/CMSC471Project3/)

## Team
 
- Harini Narayanan
- Nithya Sunkara
- Samantha Peguero

## Interactive pieces
1. **The feared price**: drag an inflation target along a stylized Phillips curve to see the textbook job cost.
2. **America's attempts**: an animated connected scatter of U.S. inflation vs. unemployment (1970–2021) with four
   disinflation episodes (1974–76, 1980–83, 1990–94, 2011–15). It is linked both ways to a monthly FRED timeline of
   unemployment and unemployment duration (episode band + brushing).
3. **What sets the price**: a simulator where you set central-bank credibility and toughness, run the policy, and
   compare the job cost of each run in a results table.
4. **Around the world**: every disinflation episode detected in World Bank data. Dots show inflation cut vs. rise
   in unemployment, bars show the share painless by decade, and you can filter by income group, toggle the data
   source, and click a dot to drill into a country.
5. **A dataset that can't answer**: day-to-day changes in a synthetic Kaggle dataset vs. year-to-year U.S. changes.

## Data
- `data/inflation interest unemployment.csv`: World Bank World Development Indicators (CPI inflation, real interest
  rate, unemployment national and modeled ILO estimates), 1970–2021. [Inflation, Interest and Unemployment Rate](https://www.kaggle.com/datasets/prasertk/inflation-interest-and-unemployment-rate)
- `data/economics.csv`: FRED (St. Louis Fed) U.S. monthly series, as packaged in the R `ggplot2` library. [U.S. Economic Time Series](https://www.kaggle.com/datasets/utkarshx27/us-economic-time-series)
- `data/finance_economics_dataset.csv`: Kaggle finance & economics dataset (daily, 2000–2008). Our analysis
  indicates it is synthetic (uniform distributions, lag-1 autocorrelation ≈ 0.01), so it is used only as a contrast case.

## Running
Code: `index.html`, `css/styles.css`, `js/script.js`. Serve the folder over HTTP (e.g. `python3 -m http.server`)
or use GitHub Pages. Opening the file directly from disk blocks the CSV loads.
