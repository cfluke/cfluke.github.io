1. Colouring not quite working for new branch when adding to inspect panel
2. Not happy with placement of metadata panel.  Consier making this horizontal below the new item.
3. Rather than the new branch appearing in the big image panel, make this whatever node that I click on.  Click on the image. So sequence is: Branch, Click.
4. Need a highlight colour for selected. Suggest making the box slightly bigger so that an Inspect colour border is retained inside a Current node border.
5. Edges are not showing the transformation on hover (e.g. as a tooltip)
6. Branch menu needs some thought now. Very hard to read. Needs an apply button. Parameters should only relat to the transformation mode. Select mode, change paramters, Apply or Cancel transformation.


-----

1. Gold is not working as one of the four Inspection colours as I cannot distinguish it form yellow. Suggest cyna, magenta, green,

2. In the inspect panel, now want to be add to drag and drop to change the order that the (maximum) four inspected versions are arranged.  

3. Now thinking about separating the current actions from the overall environment.  Want a separate web landing page, so that the tree functionality we've been working on moves to a different page.  The landing page should have a placeholder to explain the project.  The landing page should have options to:
A. Create a mock image
B. Select and Load an image (FITS) 
C. Select and Load a project

4. Implement save and load functionality.

-----

1. As soon as the Branch menu is created, the tooltip should disappear.
2. The branch menu should shift to the right more. The left-hand edge should be slightly beyond the right-hand edge of the highlighted bounding box for the current leaf. 
3. When an inspected object is moved or re-arranged, do not change the colours.  Colour must be preserved.
4. We now need another horizontal metadata panel below the four inspection windows.  Hovering a mouse over one of these windows should show the metadata.
5. When saving a project, I need to be able to specify a directory and a file name.
6. Default clipping for loading a fits file: lower percentil = 0.0 upper percentile = 100 so that starting point is ALL the available data.
7. In the tree diagram panel, I need to be able to drag within the panel (not clicking on a node), as an addition to using the scroll bars.
8. In the panel with the current selected node, need to plot a histogram. Histogram should indicate:
A. the full data range
B. the current clip range
C. Toggle log/linear y-axis
D. Default of 256 bins
9. If there are three nodes selected then there is an implicit Red, Green, Blue.  Add a create RGB button somewhere in the interface and build that image in a pop-up panel




---------
1. Reformat the metadata in the top single selected panel to match the formatting now used in the lower metadata panel
2. On the landing page, position the three options vertically rather than horizontally.
3. On the landing page, provide an option to deploy a random tree that is fully populated to depth 8. Then randomly select three different nodes for inspection. 
4. Provide a placeholder for a textbox to the right of each of the start-up options where some more text can be added later. Use lorem ipsum for now.
5. Put an astriage header in the main panel of the landing page. Do not need the top short panel on the landing page.



--- 
1. The landing page is not formatted well.
2. Generate random tree did not work. Let's start with depth 4 in case it is a memory issue
3. In the branching panel, add zoom in/out to resize via the scoll wheel whne in the panel

